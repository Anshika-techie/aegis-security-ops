import ipaddress
from datetime import datetime, timedelta, timezone

from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import jwt_required

from backend.models.audit_model import record_audit_log
from backend.security.authorization import admin_required, current_user

admin_management_bp = Blueprint("admin_management", __name__, url_prefix="/api/admin")
_SEVERITIES = {"critical", "high", "medium", "low"}
_RULE_IDS = {
    "sql_injection",
    "xss",
    "path_traversal",
    "brute_force",
    "abnormal_request_rate",
    "command_injection",
}


def _db():
    return current_app.extensions["mongo_db"]


def _actor_id():
    return current_user()["_id"]


def _serialize_rule(rule):
    return {
        "ruleId": rule["rule_id"],
        "name": rule["name"],
        "category": rule["category"],
        "description": rule["description"],
        "enabled": rule["enabled"],
        "severity": rule["severity"],
        "threshold": rule.get("threshold"),
        "windowSeconds": rule.get("window_seconds"),
        "createdAt": rule.get("created_at").isoformat() if rule.get("created_at") else None,
        "updatedAt": rule.get("updated_at").isoformat() if rule.get("updated_at") else None,
    }


@admin_management_bp.get("/detection-rules")
@jwt_required()
@admin_required
def list_detection_rules():
    rules = _db().detection_rules.find({}).sort("rule_id", 1)
    return jsonify(rules=[_serialize_rule(rule) for rule in rules])


@admin_management_bp.patch("/detection-rules/<rule_id>")
@jwt_required()
@admin_required
def update_detection_rule(rule_id):
    if rule_id not in _RULE_IDS:
        return jsonify(error="Detection rule was not found."), 404
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or not body:
        return jsonify(error="At least one supported rule setting is required."), 400
    if set(body) - {"enabled", "severity", "threshold", "windowSeconds"}:
        return jsonify(error="Rule contains an unsupported setting."), 400

    updates = {}
    if "enabled" in body:
        if type(body["enabled"]) is not bool:
            return jsonify(error="enabled must be a boolean."), 400
        updates["enabled"] = body["enabled"]
    if "severity" in body:
        if body["severity"] not in _SEVERITIES:
            return jsonify(error="severity must be critical, high, medium, or low."), 400
        updates["severity"] = body["severity"]
    if "threshold" in body:
        if rule_id not in {"brute_force", "abnormal_request_rate"}:
            return jsonify(error="This rule does not support a threshold."), 400
        if type(body["threshold"]) is not int or not 1 <= body["threshold"] <= 100000:
            return jsonify(error="threshold must be an integer between 1 and 100000."), 400
        updates["threshold"] = body["threshold"]
    if "windowSeconds" in body:
        if rule_id != "abnormal_request_rate":
            return jsonify(error="Only the request-rate rule supports a time window."), 400
        if type(body["windowSeconds"]) is not int or not 1 <= body["windowSeconds"] <= 3600:
            return jsonify(error="windowSeconds must be an integer between 1 and 3600."), 400
        updates["window_seconds"] = body["windowSeconds"]

    db = _db()
    before = db.detection_rules.find_one({"rule_id": rule_id})
    updates["updated_at"] = datetime.now(timezone.utc)
    db.detection_rules.update_one({"rule_id": rule_id}, {"$set": updates})
    after = db.detection_rules.find_one({"rule_id": rule_id})
    record_audit_log(
        db.security_audit_logs,
        actor_id=_actor_id(),
        action="detection_rule.updated",
        changes={
            "ruleId": rule_id,
            "from": {key: before.get(key) for key in updates if key != "updated_at"},
            "to": {key: after.get(key) for key in updates if key != "updated_at"},
        },
    )
    return jsonify(rule=_serialize_rule(after))


@admin_management_bp.get("/system-settings")
@jwt_required()
@admin_required
def get_system_settings():
    doc = _db().system_settings.find_one({"_id": "global"}) or {}
    return jsonify(settings={"ipBlockDurationMinutes": 15, **doc.get("settings", {})})


@admin_management_bp.put("/system-settings")
@jwt_required()
@admin_required
def update_system_settings():
    body = request.get_json(silent=True)
    settings = body.get("settings") if isinstance(body, dict) else None
    if not isinstance(settings, dict) or not settings:
        return jsonify(error="A non-empty settings object is required."), 400
    if set(settings) - {"ipBlockDurationMinutes"}:
        return jsonify(error="Settings contain an unsupported value."), 400
    duration = settings.get("ipBlockDurationMinutes")
    if type(duration) is not int or not 1 <= duration <= 1440:
        return jsonify(error="ipBlockDurationMinutes must be between 1 and 1440."), 400

    db = _db()
    existing = db.system_settings.find_one({"_id": "global"}) or {}
    merged = {"ipBlockDurationMinutes": 15, **existing.get("settings", {}), **settings}
    now = datetime.now(timezone.utc)
    db.system_settings.update_one(
        {"_id": "global"},
        {
            "$set": {"settings": merged, "updated_at": now, "updated_by": str(_actor_id())},
            "$setOnInsert": {"created_at": now},
        },
        upsert=True,
    )
    record_audit_log(
        db.security_audit_logs,
        actor_id=_actor_id(),
        action="system_settings.updated",
        changes={"from": existing.get("settings", {}), "to": merged},
    )
    return jsonify(settings=merged)


@admin_management_bp.post("/blocked-ips")
@jwt_required()
@admin_required
def block_ip():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify(error="A JSON request body is required."), 400
    raw_ip = body.get("ipAddress")
    reason = body.get("reason")
    duration = body.get("durationMinutes", 60)
    if not isinstance(raw_ip, str):
        return jsonify(error="A valid IP address is required."), 400
    try:
        address = str(ipaddress.ip_address(raw_ip.strip()))
    except ValueError:
        return jsonify(error="A valid IP address is required."), 400
    if not isinstance(reason, str) or not 3 <= len(reason.strip()) <= 500:
        return jsonify(error="reason must be between 3 and 500 characters."), 400
    if type(duration) is not int or not 1 <= duration <= 10080:
        return jsonify(error="durationMinutes must be between 1 and 10080."), 400

    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=duration)
    db = _db()
    db.blocked_ips.update_one(
        {"ip_address": address},
        {
            "$set": {
                "ip_address": address,
                "reason": reason.strip(),
                "created_at": now,
                "expires_at": expires_at,
                "block_type": "admin",
                "blocked_by": str(_actor_id()),
            }
        },
        upsert=True,
    )
    record_audit_log(
        db.security_audit_logs,
        actor_id=_actor_id(),
        action="ip.blocked",
        changes={"ipAddress": address, "reason": reason.strip(), "expiresAt": expires_at.isoformat()},
    )
    return jsonify(
        blocked_ip={
            "ipAddress": address,
            "reason": reason.strip(),
            "createdAt": now.isoformat(),
            "expiresAt": expires_at.isoformat(),
            "blockedBy": str(_actor_id()),
        }
    ), 201


@admin_management_bp.delete("/blocked-ips/<path:ip_address>")
@jwt_required()
@admin_required
def unblock_ip(ip_address):
    try:
        address = str(ipaddress.ip_address(ip_address))
    except ValueError:
        return jsonify(error="A valid IP address is required."), 400
    db = _db()
    removed = db.blocked_ips.find_one_and_delete({"ip_address": address})
    if removed is None:
        return jsonify(error="Blocked IP was not found."), 404
    record_audit_log(
        db.security_audit_logs,
        actor_id=_actor_id(),
        action="ip.unblocked",
        changes={"ipAddress": address, "previousReason": removed.get("reason", "")},
    )
    return jsonify(unblocked=True, ipAddress=address)
