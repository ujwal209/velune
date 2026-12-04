import hashlib
import hmac
import ipaddress
import os
import secrets
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from typing import Annotated, Literal

import phonenumbers
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field, SecretStr, StringConstraints
from pymongo import MongoClient, ReturnDocument
from pymongo.errors import DuplicateKeyError, PyMongoError
from pymongo.server_api import ServerApi

from auth_mail import relay_settings, send_code
from markets import market_for

router = APIRouter(prefix="/api/auth", tags=["auth"])
hasher = PasswordHasher()
# This hash gives unknown-account logins the same password work as known accounts.
dummy_hash = hasher.hash(secrets.token_urlsafe(32))
CODE_SECONDS = 600
CHALLENGE_SECONDS = 1800
RESEND_SECONDS = 60
SESSION_SECONDS = 60 * 60 * 24 * 14
MAX_ATTEMPTS = 5
Purpose = Literal["signup", "reset"]
Token = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]
Code = Annotated[str, StringConstraints(pattern=r"^[0-9]{6}$")]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Country = Annotated[str, StringConstraints(pattern=r"^[A-Z]{2}$")]
Phone = Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)]
NewPassword = Annotated[SecretStr, Field(min_length=12, max_length=128)]


class EmailInput(BaseModel):
    email: EmailStr


class Registration(EmailInput):
    name: Name
    country: Country
    phone: Phone | None = None
    password: NewPassword


class Login(EmailInput):
    password: Annotated[SecretStr, Field(min_length=1, max_length=128)]


class ChallengeInput(BaseModel):
    challenge: Token


class Verification(ChallengeInput):
    code: Code


class PasswordReset(Verification):
    password: NewPassword


class ProfileInput(BaseModel):
    marketing_opt_in: bool | None = None
    name: Name
    country: Country
    phone: Phone | None = None


def now():
    return datetime.now(UTC)


def digest(namespace, value):
    key = os.getenv("AUTH_SECRET") or os.getenv("JWT_SECRET") or ""
    if len(key.encode()) < 32:
        raise HTTPException(503, "Accounts are temporarily unavailable.")
    return hmac.new(key.encode(), f"velune:{namespace}:{value}".encode(), hashlib.sha256).hexdigest()


@lru_cache
def mongo():
    uri = os.getenv("MONGODB_URI")
    database_name = os.getenv("DB_NAME")
    if not uri or not database_name:
        raise HTTPException(503, "Accounts are temporarily unavailable.")
    digest("configuration", "check")
    client = MongoClient(uri, server_api=ServerApi("1"), tz_aware=True, serverSelectionTimeoutMS=5000)
    try:
        database = client[database_name]
        for name in ("velune_challenges", "velune_sessions", "velune_rate_limits"):
            database[name].create_index("expires_at", expireAfterSeconds=0)
        return database
    except PyMongoError:
        client.close()
        raise


def client_address(request):
    proxy = os.getenv("AUTH_PROXY_SECRET", "")
    supplied = request.headers.get("x-velune-proxy", "")
    forwarded = request.headers.get("x-velune-client-ip", "")
    if len(proxy) >= 32 and hmac.compare_digest(proxy.encode(), supplied.encode()) and forwarded:
        try:
            return str(ipaddress.ip_address(forwarded))
        except ValueError:
            pass
    return request.client.host if request.client else "unknown"


def rate_limit(db, scope, identity, limit, window):
    instant = now()
    bucket = int(instant.timestamp()) // window
    identifier = digest("rate", f"{scope}:{identity}:{bucket}")
    query = {"_id": identifier}
    update = {"$inc": {"count": 1}, "$setOnInsert": {"expires_at": instant + timedelta(seconds=window * 2)}}
    try:
        entry = db.velune_rate_limits.find_one_and_update(query, update, upsert=True, return_document=ReturnDocument.AFTER)
    except DuplicateKeyError:
        entry = db.velune_rate_limits.find_one_and_update(query, update, return_document=ReturnDocument.AFTER)
    if entry["count"] > limit:
        retry = window - int(instant.timestamp()) % window
        raise HTTPException(429, "Too many attempts. Please wait and try again.", headers={"Retry-After": str(retry)})


def phone_number(phone, country):
    market_for(country)
    if not phone:
        return None
    try:
        number = phonenumbers.parse(phone, country)
        if phonenumbers.is_valid_number(number):
            return phonenumbers.format_number(number, phonenumbers.PhoneNumberFormat.E164)
    except phonenumbers.NumberParseException:
        pass
    raise HTTPException(422, "Enter a valid phone number or leave it blank.")


def profile(user):
    return {"email": user["_id"], "name": user["name"], "country": user["country"], "phone": user.get("phone"),
            "avatar": user.get("avatar"), "marketing_opt_in": bool(user.get("marketing_opt_in"))}


def issue_session(db, user):
    token = secrets.token_urlsafe(32)
    db.velune_sessions.insert_one({
        "_id": digest("session", token),
        "email": user["_id"],
        "credential_version": user["credential_version"],
        "expires_at": now() + timedelta(seconds=SESSION_SECONDS),
    })
    return {"user": profile(user), "session": token, "expires_in": SESSION_SECONDS}


def signed_in(request: Request, db=Depends(mongo)):
    authorization = request.headers.get("authorization", "")
    if not authorization.startswith("Bearer ") or len(authorization) != 50:
        raise HTTPException(401, "Please sign in.")
    session_id = digest("session", authorization[7:])
    session = db.velune_sessions.find_one({"_id": session_id, "expires_at": {"$gt": now()}})
    if session is None:
        raise HTTPException(401, "Please sign in.")
    user = db.velune_users.find_one(
        {"_id": session["email"], "credential_version": session["credential_version"]},
        {"password_hash": 0},
    )
    if user is None:
        raise HTTPException(401, "Please sign in.")
    return user, session_id


def code_fields(challenge_id, sent_at):
    code = f"{secrets.randbelow(1_000_000):06d}"
    return code, {
        "code_hash": digest("code", f"{challenge_id}:{code}"),
        "code_expires_at": sent_at + timedelta(seconds=CODE_SECONDS),
        "resend_at": sent_at + timedelta(seconds=RESEND_SECONDS),
    }


def start_challenge(db, email, purpose, payload, relay, background):
    token = secrets.token_urlsafe(32)
    challenge_id = digest("challenge", token)
    instant = now()
    code, fields = code_fields(challenge_id, instant)
    db.velune_challenges.insert_one({
        "_id": challenge_id, "email": email, "purpose": purpose, "payload": payload,
        "attempts": 0, "expires_at": instant + timedelta(seconds=CHALLENGE_SECONDS), **fields,
    })
    if payload is not None:
        background.add_task(send_code, relay, email, code, purpose)
    return {"challenge": token, "expires_in": CHALLENGE_SECONDS, "resend_in": RESEND_SECONDS}


@router.post("/register", status_code=202)
def register(body: Registration, request: Request, background: BackgroundTasks, db=Depends(mongo)):
    email = str(body.email).lower()
    phone = phone_number(body.phone, body.country)
    relay = relay_settings()
    rate_limit(db, "signup-ip", client_address(request), 35, 600)
    rate_limit(db, "signup-email", email, 3, 900)
    password_hash = hasher.hash(body.password.get_secret_value())
    exists = db.velune_users.find_one({"_id": email}, {"_id": 1})
    payload = None if exists else {
        "name": body.name, "country": body.country, "phone": phone, "password_hash": password_hash,
    }
    return start_challenge(db, email, "signup", payload, relay, background)


@router.post("/forgot-password", status_code=202)
def forgot_password(body: EmailInput, request: Request, background: BackgroundTasks, db=Depends(mongo)):
    email = str(body.email).lower()
    relay = relay_settings()
    rate_limit(db, "reset-ip", client_address(request), 35, 600)
    rate_limit(db, "reset-email", email, 3, 900)
    user = db.velune_users.find_one({"_id": email}, {"credential_version": 1})
    payload = {"credential_version": user["credential_version"]} if user else None
    return start_challenge(db, email, "reset", payload, relay, background)


@router.post("/resend")
def resend(body: ChallengeInput, request: Request, background: BackgroundTasks, db=Depends(mongo)):
    relay = relay_settings()
    instant = now()
    challenge_id = digest("challenge", body.challenge)
    active = {"_id": challenge_id, "expires_at": {"$gt": instant}, "attempts": {"$lt": MAX_ATTEMPTS}}
    challenge = db.velune_challenges.find_one(active)
    if challenge is None:
        raise HTTPException(400, "This code request expired. Start again to get a new code.")
    if challenge["resend_at"] > instant:
        wait = max(1, int((challenge["resend_at"] - instant).total_seconds()) + 1)
        raise HTTPException(429, f"Wait {wait} seconds before requesting another code.", headers={"Retry-After": str(wait)})
    rate_limit(db, "resend-ip", client_address(request), 40, 600)
    rate_limit(db, "resend-email", challenge["email"], 4, 1800)
    code, fields = code_fields(challenge_id, instant)
    result = db.velune_challenges.update_one({**active, "resend_at": {"$lte": instant}}, {"$set": fields})
    if not result.modified_count:
        raise HTTPException(429, "Please wait before requesting another code.")
    if challenge["payload"] is not None:
        background.add_task(send_code, relay, challenge["email"], code, challenge["purpose"])
    return {"resend_in": RESEND_SECONDS}


def consume_code(db, body, purpose, request):
    rate_limit(db, "verify-ip", client_address(request), 60, 600)
    instant = now()
    challenge_id = digest("challenge", body.challenge)
    expected = digest("code", f"{challenge_id}:{body.code}")
    active = {
        "_id": challenge_id, "purpose": purpose, "expires_at": {"$gt": instant},
        "code_expires_at": {"$gt": instant}, "attempts": {"$lt": MAX_ATTEMPTS},
    }
    challenge = db.velune_challenges.find_one_and_delete({**active, "code_hash": expected, "payload": {"$ne": None}})
    if challenge is None:
        db.velune_challenges.update_one(active, {"$inc": {"attempts": 1}})
        raise HTTPException(400, "Invalid or expired code. If you’ve tried several times, request a new code.")
    return challenge


@router.post("/verify-email")
def verify_email(body: Verification, request: Request, db=Depends(mongo)):
    challenge = consume_code(db, body, "signup", request)
    user = {
        "_id": challenge["email"], **challenge["payload"], "credential_version": 1, "verified_at": now(),
    }
    try:
        db.velune_users.insert_one(user)
    except DuplicateKeyError:
        raise HTTPException(409, "Your email is already verified. Please sign in.") from None
    return issue_session(db, user)


@router.post("/reset-password", status_code=204)
def reset_password(body: PasswordReset, request: Request, db=Depends(mongo)):
    challenge = consume_code(db, body, "reset", request)
    password_hash = hasher.hash(body.password.get_secret_value())
    result = db.velune_users.update_one(
        {"_id": challenge["email"], "credential_version": challenge["payload"]["credential_version"]},
        {"$set": {"password_hash": password_hash}, "$inc": {"credential_version": 1}},
    )
    if not result.modified_count:
        raise HTTPException(400, "This code is no longer valid. Request a new one.")
    return Response(status_code=204)


@router.post("/login")
def login(body: Login, request: Request, db=Depends(mongo)):
    email = str(body.email).lower()
    rate_limit(db, "login-ip", client_address(request), 60, 600)
    rate_limit(db, "login-email", email, 8, 600)
    user = db.velune_users.find_one({"_id": email})
    password_hash = user["password_hash"] if user else dummy_hash
    password = body.password.get_secret_value()
    try:
        hasher.verify(password_hash, password)
    except VerifyMismatchError:
        raise HTTPException(401, "Email or password is incorrect.") from None
    if user is None:
        raise HTTPException(401, "Email or password is incorrect.")
    if hasher.check_needs_rehash(password_hash):
        db.velune_users.update_one(
            {"_id": email, "password_hash": password_hash},
            {"$set": {"password_hash": hasher.hash(password)}},
        )
    return issue_session(db, user)


@router.get("/me")
def me(authenticated=Depends(signed_in)):
    return {"user": profile(authenticated[0])}


@router.patch("/me")
def update_profile(body: ProfileInput, authenticated=Depends(signed_in), db=Depends(mongo)):
    user, _ = authenticated
    phone = phone_number(body.phone, body.country)
    changes = {"name": body.name, "country": body.country, "phone": phone}
    if body.marketing_opt_in is not None:
        changes["marketing_opt_in"] = body.marketing_opt_in
        if body.marketing_opt_in and not user.get("marketing_token"):
            changes["marketing_token"] = secrets.token_urlsafe(32)
    updated = db.velune_users.find_one_and_update(
        {"_id": user["_id"], "credential_version": user["credential_version"]},
        {"$set": changes},
        return_document=ReturnDocument.AFTER,
    )
    if updated is None:
        raise HTTPException(401, "Please sign in again.")
    return {"user": profile(updated)}


class UnsubscribeInput(BaseModel):
    token: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")


@router.post("/unsubscribe", status_code=204)
def unsubscribe(body: UnsubscribeInput, db=Depends(mongo)):
    db.velune_users.update_one({"marketing_token": body.token}, {"$set": {"marketing_opt_in": False}})
    return Response(status_code=204)


@router.post("/logout", status_code=204)
def logout(authorization: Annotated[str | None, Header()] = None, db=Depends(mongo)):
    if authorization and authorization.startswith("Bearer ") and len(authorization) == 50:
        db.velune_sessions.delete_one({"_id": digest("session", authorization[7:])})
    return Response(status_code=204)
