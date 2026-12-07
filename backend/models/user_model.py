from datetime import datetime, timezone

from werkzeug.security import check_password_hash, generate_password_hash


def create_user(collection, name, email, password):
    now = datetime.now(timezone.utc)
    document = {
        "name": name.strip(),
        "email": email.strip().lower(),
        "password_hash": generate_password_hash(password, method="scrypt"),
        "role": "analyst",
        "is_active": True,
        "title": "Security Analyst",
        "department": "Security Operations",
        "location": "",
        "phone": "",
        "settings": {},
        "created_at": now,
        "updated_at": now,
    }
    result = collection.insert_one(document)
    document["_id"] = result.inserted_id
    return document


def verify_password(user, password):
    return check_password_hash(user["password_hash"], password)


def public_user(user):
    created_at = user.get("created_at", datetime.now(timezone.utc))
    if created_at.tzinfo is None:
        created_at = created_at.replace(tzinfo=timezone.utc)
    return {
        "id": str(user["_id"]),
        "name": user["name"],
        "email": user["email"],
        "role": user.get("role", "analyst"),
        "active": user.get("is_active", True),
        "title": user.get("title", ""),
        "department": user.get("department", ""),
        "location": user.get("location", ""),
        "phone": user.get("phone", ""),
        "settings": user.get("settings", {}),
        "joined": created_at.date().isoformat(),
    }
