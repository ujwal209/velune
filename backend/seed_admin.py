from getpass import getpass
from pathlib import Path

from argon2.exceptions import VerifyMismatchError
from dotenv import load_dotenv
from pydantic import EmailStr, TypeAdapter

from auth import hasher, mongo, now


def seed_owner(db, email: str, password: str) -> bool:
    email = str(TypeAdapter(EmailStr).validate_python(email)).lower()
    if not 10 <= len(password) <= 128:
        raise ValueError("The owner password must be between 10 and 128 characters.")

    existing = db.velune_admins.find_one({"_id": "owner"})
    if existing and existing["email"] == email:
        try:
            if hasher.verify(existing["password_hash"], password) and not hasher.check_needs_rehash(existing["password_hash"]):
                return False
        except VerifyMismatchError:
            pass

    db.velune_admins.update_one(
        {"_id": "owner"},
        {"$set": {"email": email, "password_hash": hasher.hash(password), "updated_at": now()}},
        upsert=True,
    )
    return True


if __name__ == "__main__":
    load_dotenv(Path(__file__).with_name(".env"))
    email = input("Owner email: ").strip()
    password = getpass("Owner password: ")
    if password != getpass("Confirm password: "):
        raise SystemExit("Passwords do not match.")
    changed = seed_owner(mongo(), email, password)
    print("Owner credential saved." if changed else "Owner credential already matches.")
