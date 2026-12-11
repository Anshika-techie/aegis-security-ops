import re
from datetime import datetime, timezone

from bson import ObjectId
from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import create_access_token, jwt_required
from pymongo.errors import DuplicateKeyError

from backend.models.user_model import create_user, public_user, verify_password
from backend.models.event_model import record_security_event
from backend.security.authorization import authenticated_user_required, current_user
from backend.security.brute_force import (
    active_block,
    record_failed_login,
    record_successful_login,
)

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")
_EMAIL = re.compile(r"^[^@\s]{1,254}@[^@\s]{1,253}\.[^@\s]{2,}$")
_PROFILE_LIMITS = {"name": 100, "title": 100, "location": 100, "phone": 40}
_SETTINGS_FIELDS = {
    "notifications": {"critical", "dailyDigest", "weeklyReport", "productUpdates"},
    "detection": {"autoBlock", "stepUp", "botMitigation", "retainPayloads"},
    "defaults": {"range", "timezone", "density", "timeout"},
}


def _json_body():
    body = request.get_json(silent=True)
    return body if isinstance(body, dict) else None


@auth_bp.post("/register")
def register():
    body = _json_body()
    if body is None:
        return jsonify(error="A JSON request body is required."), 400
    name = body.get("name")
    email = body.get("email")
    password = body.get("password")
    if not isinstance(name, str) or not 2 <= len(name.strip()) <= 100:
        return jsonify(error="Name must be between 2 and 100 characters."), 400
    if not isinstance(email, str) or len(email) > 254 or not _EMAIL.fullmatch(email.strip()):
        return jsonify(error="A valid email address is required."), 400
    if not isinstance(password, str) or not 8 <= len(password) <= 128:
        return jsonify(error="Password must be between 8 and 128 characters."), 400

    users = current_app.extensions["mongo_db"].users
    if users.find_one({"email": email.strip().lower()}, {"_id": 1}):
        return jsonify(error="An account with this email already exists."), 409
    try:
        user = create_user(users, name, email, password)
    except DuplicateKeyError:
        return jsonify(error="An account with this email already exists."), 409

    token = create_access_token(identity=str(user["_id"]))
    return jsonify(user=public_user(user), access_token=token), 201


@auth_bp.post("/login")
def login():
    body = _json_body()
    if body is None:
        return jsonify(error="A JSON request body is required."), 400
    email = body.get("email")
    password = body.get("password")
    if not isinstance(email, str) or not isinstance(password, str):
        return jsonify(error="Email and password are required."), 400
    if len(email) > 254 or len(password) > 128:
        return jsonify(error="Invalid email or password."), 401

    db = current_app.extensions["mongo_db"]
    ip_address = request.remote_addr or "unknown"
    if active_block(db.blocked_ips, ip_address):
        return jsonify(error="Too many failed login attempts; this IP is temporarily blocked."), 429

    user = db.users.find_one({"email": email.strip().lower()})
    if user is None or not verify_password(user, password):
        blocked = record_failed_login(db, ip_address, email, current_app.config)
        if blocked:
            record_security_event(
                db.security_events,
                attack_type="brute_force",
                source_ip=ip_address,
                endpoint=request.url_rule.rule if request.url_rule else "/<unmatched>",
                method=request.method,
                reason="Failed login threshold exceeded for an IP or account",
                severity=(
                    db.detection_rules.find_one({"rule_id": "brute_force"}) or {}
                ).get("severity", "high"),
                action="blocked",
                status_code=429,
            )
            return jsonify(error="Too many failed login attempts; this IP is temporarily blocked."), 429
        return jsonify(error="Invalid email or password."), 401

    record_successful_login(db, ip_address, email, current_app.config)
    token = create_access_token(identity=str(user["_id"]))
    return jsonify(user=public_user(user), access_token=token), 200


@auth_bp.get("/me")
@jwt_required()
@authenticated_user_required
def me():
    return jsonify(user=public_user(current_user()))


@auth_bp.patch("/me")
@jwt_required()
@authenticated_user_required
def update_me():
    body = _json_body()
    if body is None:
        return jsonify(error="A JSON request body is required."), 400

    updates = {}
    for field, limit in _PROFILE_LIMITS.items():
        if field not in body:
            continue
        value = body[field]
        if not isinstance(value, str) or len(value.strip()) > limit:
            return jsonify(error=f"{field} must be a string of at most {limit} characters."), 400
        updates[field] = value.strip()
    if "name" in updates and len(updates["name"]) < 2:
        return jsonify(error="Name must be at least 2 characters."), 400
    if "email" in body:
        email = body["email"]
        if not isinstance(email, str) or len(email) > 254 or not _EMAIL.fullmatch(email.strip()):
            return jsonify(error="A valid email address is required."), 400
        normalized_email = email.strip().lower()
        identity = current_user()["_id"]
        duplicate = current_app.extensions["mongo_db"].users.find_one(
            {"email": normalized_email, "_id": {"$ne": identity}},
            {"_id": 1},
        )
        if duplicate:
            return jsonify(error="An account with this email already exists."), 409
        updates["email"] = normalized_email
    if not updates:
        return jsonify(error="At least one editable profile field is required."), 400

    updates["updated_at"] = datetime.now(timezone.utc)
    users = current_app.extensions["mongo_db"].users
    try:
        users.update_one({"_id": current_user()["_id"]}, {"$set": updates})
    except DuplicateKeyError:
        return jsonify(error="An account with this email already exists."), 409
    updated_user = users.find_one({"_id": current_user()["_id"]})
    return jsonify(user=public_user(updated_user))


@auth_bp.get("/settings")
@jwt_required()
@authenticated_user_required
def get_settings():
    return jsonify(settings=current_user().get("settings", {}))


@auth_bp.put("/settings")
@jwt_required()
@authenticated_user_required
def update_settings():
    body = _json_body()
    if body is None or not isinstance(body.get("settings"), dict):
        return jsonify(error="A settings object is required."), 400

    settings = body["settings"]
    if set(settings) - set(_SETTINGS_FIELDS):
        return jsonify(error="Settings contain an unsupported section."), 400
    for section, allowed_fields in _SETTINGS_FIELDS.items():
        values = settings.get(section, {})
        if not isinstance(values, dict) or set(values) - allowed_fields:
            return jsonify(error=f"{section} settings are invalid."), 400
        if section in {"notifications", "detection"} and any(
            not isinstance(value, bool) for value in values.values()
        ):
            return jsonify(error=f"{section} settings must contain boolean values."), 400
    defaults = settings.get("defaults", {})
    if "range" in defaults and defaults["range"] not in {"24h", "7d", "30d", "90d"}:
        return jsonify(error="Default range must be one of 24h, 7d, 30d, or 90d."), 400
    if "density" in defaults and defaults["density"] not in {"comfortable", "compact"}:
        return jsonify(error="Default density is invalid."), 400
    if "timeout" in defaults and defaults["timeout"] not in {"15", "30", "60"}:
        return jsonify(error="Default timeout is invalid."), 400
    if "timezone" in defaults and (
        not isinstance(defaults["timezone"], str) or len(defaults["timezone"]) > 64
    ):
        return jsonify(error="Default timezone is invalid."), 400

    users = current_app.extensions["mongo_db"].users
    users.update_one(
        {"_id": current_user()["_id"]},
        {"$set": {"settings": settings, "updated_at": datetime.now(timezone.utc)}},
    )
    return jsonify(settings=settings)
