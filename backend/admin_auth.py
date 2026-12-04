import secrets
from datetime import timedelta
from typing import Literal

from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field
from pymongo.errors import DuplicateKeyError

from auth import Login, NewPassword, Token, client_address, digest, dummy_hash, hasher, mongo, now, rate_limit
from auth_mail import deliver_message, relay_settings
from mail_templates import message, store_url

router = APIRouter(prefix="/api/admin", tags=["admin"])
SESSION_SECONDS = 8 * 60 * 60
Permission = Literal["catalog", "orders", "marketing", "reports"]
PERMISSIONS = ("catalog", "orders", "marketing", "reports")


def admin_account(db, email):
    owner = db.velune_admins.find_one({"_id": "owner", "email": email})
    if owner:
        return {**owner, "role": "owner", "permissions": list(PERMISSIONS), "primary": True}
    return db.velune_admins.find_one({"_id": email, "status": "active"})


def credential_version(account):
    return digest('admin-credential', account['password_hash'] + account.get('auth_generation', ''))


def require_admin(request: Request, db=Depends(mongo)):
    authorization = request.headers.get("Authorization", "")
    if not authorization.startswith("Bearer ") or len(authorization) != 50:
        raise HTTPException(401, "Administrator sign-in required.")
    session = db.velune_sessions.find_one({
        "_id": digest("admin-session", authorization[7:]), "scope": "admin", "expires_at": {"$gt": now()},
    })
    if session:
        account = admin_account(db, session["email"])
        if account and session["credential_version"] == credential_version(account):
            return {**session, "role": account["role"], "permissions": account["permissions"], "primary": account.get("primary", False)}
    raise HTTPException(401, "Administrator sign-in required.")


def require_permission(*permissions):
    def authorize(admin=Depends(require_admin)):
        if admin["role"] != "owner" and not set(permissions).intersection(admin["permissions"]):
            raise HTTPException(403, "Your account does not have permission for this section.")
        return admin
    return authorize


def require_owner(admin=Depends(require_admin)):
    if admin["role"] != "owner":
        raise HTTPException(403, "Only store owners can manage staff access.")
    return admin


@router.post("/login")
def login(body: Login, request: Request, db=Depends(mongo)):
    email = str(body.email).lower()
    rate_limit(db, "admin-ip", client_address(request), 15, 600)
    account = admin_account(db, email)
    if account:
        rate_limit(db, "admin-login", email, 8, 600)
    try:
        hasher.verify(account["password_hash"] if account else dummy_hash, body.password.get_secret_value())
    except (VerifyMismatchError, InvalidHashError):
        raise HTTPException(401, "Email or password is incorrect.") from None
    if not account:
        raise HTTPException(401, "Email or password is incorrect.")
    token = secrets.token_urlsafe(32)
    db.velune_sessions.insert_one({
        "_id": digest("admin-session", token), "scope": "admin", "email": email,
        "credential_version": credential_version(account),
        "expires_at": now() + timedelta(seconds=SESSION_SECONDS),
    })
    return {"session": token, "expires_in": SESSION_SECONDS}


@router.get("/me")
def admin_identity(session=Depends(require_admin)):
    return {key: session[key] for key in ("email", "role", "permissions", "primary")}


@router.post("/logout", status_code=204)
def logout(session=Depends(require_admin), db=Depends(mongo)):
    db.velune_sessions.delete_one({"_id": session["_id"]})
    return Response(status_code=204)


class Access(BaseModel):
    role: Literal["owner", "manager"]
    permissions: list[Permission] = Field(default_factory=lambda: list(PERMISSIONS), max_length=4)

    def changes(self):
        return {"role": self.role, "permissions": list(PERMISSIONS) if self.role == "owner" else list(dict.fromkeys(self.permissions))}


class Invite(Access):
    email: EmailStr


class StaffUpdate(Access):
    enabled: bool


class AcceptInvite(BaseModel):
    token: Token
    password: NewPassword


def staff_record(row):
    result = {key: row[key] for key in ("email", "role", "permissions", "status")}
    if result["status"] == "invited" and row.get("invite_expires", now()) <= now():
        result["status"] = "expired"
    result["primary"] = row.get("primary", False)
    return result


@router.get("/staff")
def list_staff(page: int = 1, _admin=Depends(require_owner), db=Depends(mongo)):
    if not 1 <= page <= 100000:
        raise HTTPException(422, "Invalid staff page.")
    root = db.velune_admins.find_one({"_id": "owner"}, {"email": 1})
    rows = list(db.velune_admins.find({"_id": {"$ne": "owner"}}, {"password_hash": 0, "invite_hash": 0})
                .sort("email", 1).skip((page - 1) * 20).limit(21))
    staff = [staff_record(row) for row in rows[:20]]
    if root and page == 1:
        staff.insert(0, {"email": root["email"], "role": "owner", "permissions": list(PERMISSIONS), "status": "active", "primary": True})
    return {"staff": staff, "has_more": len(rows) > 20}


@router.post("/staff/invite", status_code=202)
def invite_staff(body: Invite, admin=Depends(require_owner), db=Depends(mongo)):
    address = str(body.email).lower()
    if db.velune_admins.find_one({"_id": "owner", "email": address}):
        raise HTTPException(409, "This email belongs to the primary owner.")
    existing = db.velune_admins.find_one({"_id": address}, {"status": 1})
    if existing and existing["status"] != "invited":
        raise HTTPException(409, "Edit the existing staff account to change its access.")
    rate_limit(db, "staff-invite-owner", admin["email"], 20, 600)
    rate_limit(db, "staff-invite-address", address, 3, 3600)
    relay = relay_settings()
    token = secrets.token_urlsafe(32)
    selector = {"_id": address, "status": "invited"}
    fields = {**body.changes(), "email": address, "status": "invited", "invite_hash": digest("staff-invite", token),
              "invite_expires": now() + timedelta(hours=48), "updated_at": now()}
    try:
        db.velune_admins.update_one(selector, {"$set": fields}, upsert=True)
    except DuplicateKeyError:
        raise HTTPException(409, "This staff account already exists.") from None
    title = "Your Velune store invitation"
    path = "/admin/accept-invite#token=" + token
    intro = f"Set a password to join Velune as a store {body.role}. This link expires in 48 hours."
    if not deliver_message(relay, address, title, intro + "\n" + store_url() + path,
                           message(title, intro, action=("Accept invitation", path))):
        raise HTTPException(502, "The invitation was saved but the relay did not accept the email. Resend it from Staff access.")
    return {"accepted": True}


@router.post("/staff/accept", status_code=204)
def accept_invite(body: AcceptInvite, request: Request, db=Depends(mongo)):
    rate_limit(db, "staff-accept", client_address(request), 15, 600)
    selector = {"invite_hash": digest("staff-invite", body.token), "status": "invited", "invite_expires": {"$gt": now()}}
    if not db.velune_admins.find_one(selector, {"_id": 1}):
        raise HTTPException(400, "This invitation is invalid or expired. Ask a store owner for a new one.")
    password_hash = hasher.hash(body.password.get_secret_value())
    if not db.velune_admins.update_one(selector, {"$set": {"status": "active", "password_hash": password_hash, "updated_at": now()},
                                                 "$unset": {"invite_hash": "", "invite_expires": ""}}).modified_count:
        raise HTTPException(400, "This invitation has already been used or replaced.")
    return Response(status_code=204)


@router.patch("/staff")
def update_staff(email: EmailStr, body: StaffUpdate, admin=Depends(require_owner), db=Depends(mongo)):
    address = str(email).lower()
    if address == admin["email"] or db.velune_admins.find_one({"_id": "owner", "email": address}):
        raise HTTPException(409, "The primary owner and your own access cannot be changed here.")
    row = db.velune_admins.find_one({"_id": address, "status": {"$in": ["active", "disabled"]}})
    if not row:
        raise HTTPException(404, "An active or disabled staff account was not found.")
    fields = {**body.changes(), "status": "active" if body.enabled else "disabled", "updated_at": now()}
    if not body.enabled:
        fields["auth_generation"] = secrets.token_urlsafe(16)
    db.velune_admins.update_one({"_id": address}, {"$set": fields})
    if not body.enabled:
        db.velune_sessions.delete_many({"email": address, "scope": "admin"})
    return staff_record({**row, **fields})
