from datetime import datetime, timedelta, timezone

from bson import ObjectId
from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required

from backend.models.audit_model import record_audit_log
from backend.models.event_model import serialize_event
from backend.security.authorization import authenticated_user_required, current_user

report_bp = Blueprint("reports", __name__, url_prefix="/api/reports")
_RANGE_DAYS = {"24h": 1, "7d": 7, "30d": 30, "90d": 90}
_REPORT_NAMES = {
    "overview": "Security overview report",
    "attacks": "Attack distribution report",
    "blocked": "Blocked requests report",
    "performance": "Detection performance report",
}


def _report_snapshot(db, report_type, range_id):
    cutoff = datetime.now(timezone.utc) - timedelta(days=_RANGE_DAYS[range_id])
    event_query = {"timestamp": {"$gte": cutoff}}
    events_count = db.security_events.count_documents(event_query)
    blocked_ids = db.security_events.aggregate(
        [
            {"$match": {**event_query, "action": "blocked"}},
            {"$group": {"_id": {"$ifNull": ["$request_id", "$_id"]}}},
            {"$count": "total"},
        ]
    )
    metrics = list(db.request_metrics.find({"date": {"$gte": cutoff}}, {"inspected": 1}))
    severity = {
        level: db.security_events.count_documents({**event_query, "severity": level})
        for level in ("critical", "high", "medium", "low")
    }
    snapshot = {
        "totalRequestsInspected": sum(metric.get("inspected", 0) for metric in metrics),
        "totalAttackEvents": events_count,
        "totalBlockedRequests": next(iter(blocked_ids), {}).get("total", 0),
        "openEvents": db.security_events.count_documents(
            {**event_query, "action": {"$ne": "blocked"}}
        ),
        "severity": severity,
    }
    if report_type == "attacks":
        snapshot["attackCategories"] = {
            row["_id"]: row["count"]
            for row in db.security_events.aggregate(
                [
                    {"$match": event_query},
                    {"$group": {"_id": "$attack_type", "count": {"$sum": 1}}},
                ]
            )
        }
    if report_type == "blocked":
        snapshot["blockedEvents"] = [
            serialize_event(event)
            for event in db.security_events.find(
                {**event_query, "action": "blocked"}
            ).sort("timestamp", -1).limit(500)
        ]
    return snapshot


def _serialize_report(report):
    return {
        "id": str(report["_id"]),
        "name": report["name"],
        "type": report["report_type"],
        "range": report["range"],
        "createdAt": report["created_at"].isoformat(),
        "createdBy": report["created_by"],
        "snapshot": report["snapshot"],
    }


@report_bp.get("")
@jwt_required()
@authenticated_user_required
def list_reports():
    db = current_app.extensions["mongo_db"]
    query = {} if current_user().get("role") == "admin" else {
        "created_by": get_jwt_identity()
    }
    try:
        limit = min(max(int(request.args.get("limit", "100")), 1), 500)
        offset = max(int(request.args.get("offset", "0")), 0)
    except ValueError:
        return jsonify(error="limit and offset must be integers."), 400
    reports = db.reports.find(query).sort("created_at", -1).skip(offset).limit(limit)
    return jsonify(
        reports=[_serialize_report(report) for report in reports],
        limit=limit,
        offset=offset,
        total=db.reports.count_documents(query),
    )


@report_bp.post("")
@jwt_required()
@authenticated_user_required
def create_report():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify(error="A JSON request body is required."), 400
    report_type = body.get("type")
    range_id = body.get("range")
    if report_type not in _REPORT_NAMES:
        return jsonify(error="Unsupported report type."), 400
    if range_id not in _RANGE_DAYS:
        return jsonify(error="range must be one of 24h, 7d, 30d, or 90d."), 400

    user = current_user()
    db = current_app.extensions["mongo_db"]
    now = datetime.now(timezone.utc)
    document = {
        "name": _REPORT_NAMES[report_type],
        "report_type": report_type,
        "range": range_id,
        "created_at": now,
        "created_by": str(user["_id"]),
        "snapshot": _report_snapshot(db, report_type, range_id),
    }
    result = db.reports.insert_one(document)
    document["_id"] = result.inserted_id
    if user.get("role") == "admin":
        record_audit_log(
            db.security_audit_logs,
            actor_id=user["_id"],
            action="report.generated",
            changes={"reportId": str(result.inserted_id), "type": report_type, "range": range_id},
        )
    return jsonify(report=_serialize_report(document)), 201


@report_bp.delete("/<report_id>")
@jwt_required()
@authenticated_user_required
def delete_report(report_id):
    if not ObjectId.is_valid(report_id):
        return jsonify(error="Report was not found."), 404
    user = current_user()
    db = current_app.extensions["mongo_db"]
    report = db.reports.find_one({"_id": ObjectId(report_id)})
    if report is None:
        return jsonify(error="Report was not found."), 404
    if user.get("role") != "admin" and report.get("created_by") != str(user["_id"]):
        return jsonify(error="You cannot remove this report."), 403
    db.reports.delete_one({"_id": ObjectId(report_id)})
    if user.get("role") == "admin":
        record_audit_log(
            db.security_audit_logs,
            actor_id=user["_id"],
            action="report.deleted",
            changes={"reportId": report_id, "type": report["report_type"]},
        )
    return jsonify(deleted=True, reportId=report_id)
