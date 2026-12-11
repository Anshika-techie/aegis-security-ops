import ipaddress
import re
from datetime import datetime, timezone
from urllib.parse import urlsplit

from bson import ObjectId
from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import jwt_required

from backend.models.audit_model import record_audit_log
from backend.security.authorization import admin_required, authenticated_user_required, current_user

intelligence_bp = Blueprint("intelligence", __name__, url_prefix="/api")
_TYPES = {"ipv4", "domain", "sha256", "url"}


def _serialize(entry):
    return {
        "id": str(entry["_id"]),
        "value": entry["value"],
        "type": entry["type"],
        "source": entry.get("source", ""),
        "description": entry.get("description", ""),
        "confidence": entry.get("confidence", 0),
        "tags": entry.get("tags", []),
        "active": entry.get("active", True),
        "createdAt": entry["created_at"].isoformat(),
        "updatedAt": entry["updated_at"].isoformat(),
    }


@intelligence_bp.get("/intelligence")
@jwt_required()
@authenticated_user_required
def list_intelligence():
    collection = current_app.extensions["mongo_db"].threat_intelligence
    query = {}
    if current_user().get("role") != "admin":
        query["active"] = True
    entry_type = request.args.get("type")
    if entry_type:
        if entry_type.lower() not in _TYPES:
            return jsonify(error="Unsupported intelligence type."), 400
        query["type"] = entry_type.lower()
    search = request.args.get("q", "").strip()
    if search:
        escaped = re.escape(search[:100])
        query["$or"] = [
            {"value": {"$regex": escaped, "$options": "i"}},
            {"source": {"$regex": escaped, "$options": "i"}},
            {"description": {"$regex": escaped, "$options": "i"}},
            {"tags": {"$regex": escaped, "$options": "i"}},
        ]
    try:
        limit = min(max(int(request.args.get("limit", "100")), 1), 500)
        offset = max(int(request.args.get("offset", "0")), 0)
    except ValueError:
        return jsonify(error="limit and offset must be integers."), 400
    entries = collection.find(query).sort("updated_at", -1).skip(offset).limit(limit)
    return jsonify(
        entries=[_serialize(entry) for entry in entries],
        limit=limit,
        offset=offset,
        total=collection.count_documents(query),
    )


def _validate_body(body):
    if not isinstance(body, dict):
        return None, "A JSON request body is required."
    value = body.get("value")
    entry_type = body.get("type")
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= 500:
        return None, "value must be between 1 and 500 characters."
    if not isinstance(entry_type, str) or entry_type.lower() not in _TYPES:
        return None, "type must be ipv4, domain, sha256, or url."
    normalized_type = entry_type.lower()
    normalized_value = value.strip()
    if normalized_type == "ipv4":
        try:
            if ipaddress.ip_address(normalized_value).version != 4:
                raise ValueError
        except ValueError:
            return None, "value must be a valid IPv4 address."
    elif normalized_type == "sha256" and not re.fullmatch(
        r"[a-fA-F0-9]{64}", normalized_value
    ):
        return None, "value must be a 64-character SHA-256 hexadecimal digest."
    elif normalized_type == "domain" and (
        len(normalized_value) > 253
        or not re.fullmatch(
            r"(?i)(?=.{1,253}\Z)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}",
            normalized_value,
        )
    ):
        return None, "value must be a valid domain name."
    elif normalized_type == "url":
        try:
            parsed = urlsplit(normalized_value)
            valid_url = parsed.scheme in {"http", "https"} and bool(parsed.hostname)
        except ValueError:
            valid_url = False
        if not valid_url:
            return None, "value must be an absolute HTTP or HTTPS URL."
    source = body.get("source", "")
    description = body.get("description", "")
    tags = body.get("tags", [])
    confidence = body.get("confidence", 50)
    active = body.get("active", True)
    if not isinstance(source, str) or len(source) > 200:
        return None, "source must be a string of at most 200 characters."
    if not isinstance(description, str) or len(description) > 2000:
        return None, "description must be a string of at most 2000 characters."
    if not isinstance(tags, list) or len(tags) > 30 or any(
        not isinstance(tag, str) or len(tag) > 64 for tag in tags
    ):
        return None, "tags must be a list of at most 30 short strings."
    if type(confidence) is not int or not 0 <= confidence <= 100:
        return None, "confidence must be an integer between 0 and 100."
    if type(active) is not bool:
        return None, "active must be a boolean."
    return {
        "value": normalized_value,
        "type": normalized_type,
        "source": source.strip(),
        "description": description.strip(),
        "confidence": confidence,
        "tags": [tag.strip() for tag in tags],
        "active": active,
    }, None


@intelligence_bp.post("/admin/intelligence")
@jwt_required()
@admin_required
def create_intelligence():
    fields, error = _validate_body(request.get_json(silent=True))
    if error:
        return jsonify(error=error), 400
    now = datetime.now(timezone.utc)
    document = {**fields, "created_at": now, "updated_at": now, "created_by": str(current_user()["_id"])}
    collection = current_app.extensions["mongo_db"].threat_intelligence
    result = collection.insert_one(document)
    document["_id"] = result.inserted_id
    record_audit_log(
        current_app.extensions["mongo_db"].security_audit_logs,
        actor_id=current_user()["_id"],
        action="threat_intelligence.created",
        changes={"entryId": str(result.inserted_id), "value": fields["value"], "type": fields["type"]},
    )
    return jsonify(entry=_serialize(document)), 201


@intelligence_bp.patch("/admin/intelligence/<entry_id>")
@jwt_required()
@admin_required
def update_intelligence(entry_id):
    if not ObjectId.is_valid(entry_id):
        return jsonify(error="Threat intelligence entry was not found."), 404
    fields, error = _validate_body(request.get_json(silent=True))
    if error:
        return jsonify(error=error), 400
    collection = current_app.extensions["mongo_db"].threat_intelligence
    before = collection.find_one({"_id": ObjectId(entry_id)})
    if before is None:
        return jsonify(error="Threat intelligence entry was not found."), 404
    fields["updated_at"] = datetime.now(timezone.utc)
    collection.update_one({"_id": ObjectId(entry_id)}, {"$set": fields})
    updated = collection.find_one({"_id": ObjectId(entry_id)})
    record_audit_log(
        current_app.extensions["mongo_db"].security_audit_logs,
        actor_id=current_user()["_id"],
        action="threat_intelligence.updated",
        changes={"entryId": entry_id, "value": updated["value"], "active": updated["active"]},
    )
    return jsonify(entry=_serialize(updated))


@intelligence_bp.delete("/admin/intelligence/<entry_id>")
@jwt_required()
@admin_required
def deactivate_intelligence(entry_id):
    if not ObjectId.is_valid(entry_id):
        return jsonify(error="Threat intelligence entry was not found."), 404
    collection = current_app.extensions["mongo_db"].threat_intelligence
    before = collection.find_one({"_id": ObjectId(entry_id)})
    if before is None:
        return jsonify(error="Threat intelligence entry was not found."), 404
    now = datetime.now(timezone.utc)
    collection.update_one(
        {"_id": ObjectId(entry_id)},
        {"$set": {"active": False, "updated_at": now}},
    )
    record_audit_log(
        current_app.extensions["mongo_db"].security_audit_logs,
        actor_id=current_user()["_id"],
        action="threat_intelligence.deactivated",
        changes={"entryId": entry_id, "value": before["value"]},
    )
    return jsonify(deactivated=True, entryId=entry_id)
