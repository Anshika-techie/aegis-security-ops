import getpass
import re
from datetime import datetime, timezone

from backend.app import create_app
from backend.models.audit_model import record_audit_log
from backend.models.user_model import create_user, public_user

_EMAIL = re.compile(r"^[^@\s]{1,254}@[^@\s]{1,253}\.[^@\s]{2,}$")


def bootstrap_admin(db, email, name=None, password=None):
    normalized_email = email.strip().lower()
    if not _EMAIL.fullmatch(normalized_email):
        raise ValueError("A valid email address is required.")

    users = db.users
    existing = users.find_one({"email": normalized_email})
    if existing:
        old_role = existing.get("role", "analyst")
        changes = {}
        if old_role != "admin":
            changes["role"] = {"from": old_role, "to": "admin"}
        if not existing.get("is_active", True):
            changes["active"] = {"from": False, "to": True}
        if changes:
            users.update_one(
                {"_id": existing["_id"]},
                {
                    "$set": {
                        "role": "admin",
                        "is_active": True,
                        "updated_at": datetime.now(timezone.utc),
                    }
                },
            )
            record_audit_log(
                db.security_audit_logs,
                actor_id="operator-bootstrap",
                action="user.admin_bootstrapped",
                target_user_id=existing["_id"],
                changes=changes,
            )
        return public_user(users.find_one({"_id": existing["_id"]})), False

    if not isinstance(name, str) or not 2 <= len(name.strip()) <= 100:
        raise ValueError("Name must be between 2 and 100 characters.")
    if not isinstance(password, str) or not 8 <= len(password) <= 128:
        raise ValueError("Password must be between 8 and 128 characters.")
    user = create_user(users, name, normalized_email, password)
    users.update_one({"_id": user["_id"]}, {"$set": {"role": "admin"}})
    record_audit_log(
        db.security_audit_logs,
        actor_id="operator-bootstrap",
        action="user.admin_bootstrapped",
        target_user_id=user["_id"],
        changes={"from": None, "to": "admin"},
    )
    return public_user(users.find_one({"_id": user["_id"]})), True


def main():
    app = create_app()
    try:
        db = app.extensions["mongo_db"]
        email = input("Admin account email: ").strip().lower()
        existing = db.users.find_one({"email": email}, {"_id": 1, "role": 1, "is_active": 1})
        if existing and existing.get("role") == "admin" and existing.get("is_active", True):
            print("This account is already an active administrator.")
            return
        if existing:
            print("An account already exists; its password will not be changed.")
            if input("Promote/reactivate this account as admin? [y/N]: ").strip().lower() != "y":
                print("No changes made.")
                return
            user, created = bootstrap_admin(db, email)
        else:
            name = input("Admin full name: ").strip()
            password = getpass.getpass("New admin password (8-128 characters): ")
            confirmation = getpass.getpass("Confirm admin password: ")
            if password != confirmation:
                raise ValueError("Passwords do not match.")
            user, created = bootstrap_admin(db, email, name, password)
        print(
            f"{'Created' if created else 'Promoted'} administrator account "
            f"{user['email']} (id: {user['id']})."
        )
    finally:
        app.extensions["mongo_client"].close()


if __name__ == "__main__":
    main()
