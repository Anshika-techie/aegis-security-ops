import re
from datetime import datetime, timezone

from bson import ObjectId
from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required

from backend.models.audit_model import record_audit_log, serialize_audit_log
from backend.models.user_model import public_user
from backend.security.authorization import admin_required, current_user

admin_bp = Blueprint("admin", __name__, url_prefix="/api/admin")


def _pagination():
    try:
        limit = min(max(int(request.args.get("limit", "100")), 1), 500)
        offset = max(int(request.args.get("offset", "0")), 0)
    except ValueError:
        return None, (jsonify(error="limit and offset must be integers."), 400)
    return (limit, offset), None


@admin_bp.get("/blocked-ips")
@jwt_required()
@admin_required
def blocked_ips():
    now = datetime.now(timezone.utc)
    blocks = current_app.extensions["mongo_db"].blocked_ips.find(
        {"expires_at": {"$gt": now}},
        {"_id": 0, "ip_address": 1, "reason": 1, "created_at": 1, "expires_at": 1},
    ).sort("created_at", -1)
    return jsonify(
        blocked_ips=[
            {
                "ipAddress": block["ip_address"],
                "reason": block["reason"],
                "createdAt": block["created_at"].isoformat(),
                "expiresAt": block["expires_at"].isoformat(),
                "blockType": block.get("block_type", "automatic"),
                "blockedBy": block.get("blocked_by"),
            }
            for block in blocks
        ]
    )


@admin_bp.get("/users")
@jwt_required()
@admin_required
def users():
    pagination, error = _pagination()
    if error:
        return error
    limit, offset = pagination
    collection = current_app.extensions["mongo_db"].users
    query = {}
    search = request.args.get("q", "").strip()
    if search:
        escaped = re.escape(search[:100])
        query["$or"] = [
            {"name": {"$regex": escaped, "$options": "i"}},
            {"email": {"$regex": escaped, "$options": "i"}},
        ]
    role = request.args.get("role")
    if role:
        if role not in {"admin", "analyst"}:
            return jsonify(error="role must be admin or analyst."), 400
        query["role"] = role
    active = request.args.get("active")
    if active:
        if active not in {"true", "false"}:
            return jsonify(error="active must be true or false."), 400
        query["is_active"] = {"$ne": False} if active == "true" else False
    accounts = (
        collection.find(query, {"password_hash": 0})
        .sort("created_at", -1)
        .skip(offset)
        .limit(limit)
    )
    return jsonify(
        users=[public_user(account) for account in accounts],
        limit=limit,
        offset=offset,
        total=collection.count_documents(query),
        active_count=collection.count_documents({"is_active": {"$ne": False}}),
    )


@admin_bp.patch("/users/<user_id>/role")
@jwt_required()
@admin_required
def update_user_role(user_id):
    if not ObjectId.is_valid(user_id):
        return jsonify(error="User was not found."), 404
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or body.get("role") not in {"admin", "analyst"}:
        return jsonify(error="Role must be admin or analyst."), 400

    db = current_app.extensions["mongo_db"]
    target_id = ObjectId(user_id)
    target = db.users.find_one({"_id": target_id})
    if target is None:
        return jsonify(error="User was not found."), 404
    actor = current_user()
    if str(actor["_id"]) == user_id:
        return jsonify(error="You cannot change your own role."), 409

    new_role = body["role"]
    old_role = target.get("role", "analyst")
    if old_role == "admin" and new_role != "admin" and target.get("is_active", True):
        active_admins = db.users.count_documents(
            {"role": "admin", "is_active": {"$ne": False}}
        )
        if active_admins <= 1:
            return jsonify(error="The last active administrator cannot be demoted."), 409
    if old_role != new_role:
        db.users.update_one(
            {"_id": target_id},
            {"$set": {"role": new_role, "updated_at": datetime.now(timezone.utc)}},
        )
        record_audit_log(
            db.security_audit_logs,
            actor_id=actor["_id"],
            action="user.role_changed",
            target_user_id=target_id,
            changes={"from": old_role, "to": new_role},
        )
    updated = db.users.find_one({"_id": target_id})
    return jsonify(user=public_user(updated))


@admin_bp.patch("/users/<user_id>/status")
@jwt_required()
@admin_required
def update_user_status(user_id):
    if not ObjectId.is_valid(user_id):
        return jsonify(error="User was not found."), 404
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or type(body.get("active")) is not bool:
        return jsonify(error="active must be a boolean."), 400

    db = current_app.extensions["mongo_db"]
    target_id = ObjectId(user_id)
    target = db.users.find_one({"_id": target_id})
    if target is None:
        return jsonify(error="User was not found."), 404
    actor = current_user()
    if str(actor["_id"]) == user_id and not body["active"]:
        return jsonify(error="You cannot deactivate your own account."), 409

    old_active = target.get("is_active", True)
    new_active = body["active"]
    if (
        old_active
        and not new_active
        and target.get("role", "analyst") == "admin"
        and db.users.count_documents({"role": "admin", "is_active": {"$ne": False}}) <= 1
    ):
        return jsonify(error="The last active administrator cannot be deactivated."), 409
    if old_active != new_active:
        db.users.update_one(
            {"_id": target_id},
            {"$set": {"is_active": new_active, "updated_at": datetime.now(timezone.utc)}},
        )
        record_audit_log(
            db.security_audit_logs,
            actor_id=actor["_id"],
            action="user.status_changed",
            target_user_id=target_id,
            changes={"from": old_active, "to": new_active},
        )
    updated = db.users.find_one({"_id": target_id})
    return jsonify(user=public_user(updated))


@admin_bp.get("/audit-logs")
@jwt_required()
@admin_required
def audit_logs():
    pagination, error = _pagination()
    if error:
        return error
    limit, offset = pagination
    collection = current_app.extensions["mongo_db"].security_audit_logs
    logs = collection.find({}).sort("timestamp", -1).skip(offset).limit(limit)
    return jsonify(
        audit_logs=[serialize_audit_log(entry) for entry in logs],
        limit=limit,
        offset=offset,
        total=collection.count_documents({}),
    )
