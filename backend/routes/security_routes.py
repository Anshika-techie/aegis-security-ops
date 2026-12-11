import re
from datetime import datetime, timedelta, timezone

from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import jwt_required

from backend.models.event_model import serialize_event
from backend.security.authorization import authenticated_user_required

security_bp = Blueprint("security", __name__, url_prefix="/api/security")
_RANGE_DAYS = {"24h": 1, "7d": 7, "30d": 30, "90d": 90}
_ATTACK_TYPES = (
    "sql_injection",
    "xss",
    "brute_force",
    "path_traversal",
    "abnormal_request_rate",
    "command_injection",
)


@security_bp.get("/events")
@jwt_required()
@authenticated_user_required
def events():
    db = current_app.extensions["mongo_db"]
    try:
        limit = min(max(int(request.args.get("limit", "100")), 1), 500)
        offset = max(int(request.args.get("offset", "0")), 0)
    except ValueError:
        return jsonify(error="limit and offset must be integers."), 400
    query = {}
    action = request.args.get("action")
    if action:
        if action != "blocked":
            return jsonify(error="action must be blocked when provided."), 400
        query["action"] = action
    range_id = request.args.get("range")
    if range_id:
        if range_id not in _RANGE_DAYS:
            return jsonify(error="range must be one of 24h, 7d, 30d, or 90d."), 400
        query["timestamp"] = {
            "$gte": datetime.now(timezone.utc) - timedelta(days=_RANGE_DAYS[range_id])
        }
    search = request.args.get("q", "").strip()
    if search:
        escaped = re.escape(search[:100])
        query["$or"] = [
            {"attack_type": {"$regex": escaped, "$options": "i"}},
            {"source_ip": {"$regex": escaped, "$options": "i"}},
            {"endpoint": {"$regex": escaped, "$options": "i"}},
            {"reason": {"$regex": escaped, "$options": "i"}},
            {"request_id": {"$regex": escaped, "$options": "i"}},
        ]
    cursor = (
        db.security_events.find(query)
        .sort("timestamp", -1)
        .skip(offset)
        .limit(limit)
    )
    return jsonify(
        events=[serialize_event(event) for event in cursor],
        limit=limit,
        offset=offset,
        total=db.security_events.count_documents(query),
    )


@security_bp.get("/stats")
@jwt_required()
@authenticated_user_required
def stats():
    db = current_app.extensions["mongo_db"]
    range_id = request.args.get("range", "30d")
    if range_id not in _RANGE_DAYS:
        return jsonify(error="range must be one of 24h, 7d, 30d, or 90d."), 400

    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=_RANGE_DAYS[range_id])
    event_query = {"timestamp": {"$gte": cutoff}}
    events_count = db.security_events.count_documents(event_query)
    open_incidents = db.security_events.count_documents(
        {**event_query, "action": {"$ne": "blocked"}}
    )
    blocked_request_ids = db.security_events.aggregate(
        [
            {"$match": {**event_query, "action": "blocked"}},
            {"$group": {"_id": {"$ifNull": ["$request_id", "$_id"]}}},
            {"$count": "total"},
        ]
    )
    blocked_count = next(iter(blocked_request_ids), {}).get("total", 0)
    attack_counts = {
        attack_type: db.security_events.count_documents(
            {**event_query, "attack_type": attack_type}
        )
        for attack_type in _ATTACK_TYPES
    }
    metrics = list(
        db.request_metrics.find(
            {"date": {"$gte": cutoff}},
            {"inspected": 1, "date": 1},
        )
    )
    requests_inspected = sum(metric.get("inspected", 0) for metric in metrics)
    severity_statistics = {
        severity: db.security_events.count_documents(
            {**event_query, "severity": severity.lower()}
        )
        for severity in ("critical", "high", "medium", "low")
    }
    attack_details = {
        attack_type: {
            "occurrences": 0,
            "blocked_count": 0,
            "critical_count": 0,
            "latest": None,
            "top_endpoint": None,
            "severity_counts": {},
        }
        for attack_type in _ATTACK_TYPES
    }
    endpoint_counts = {attack_type: {} for attack_type in _ATTACK_TYPES}
    for row in db.security_events.aggregate(
        [
            {"$match": event_query},
            {
                "$group": {
                    "_id": {
                        "attack_type": "$attack_type",
                        "severity": "$severity",
                        "endpoint": "$endpoint",
                    },
                    "count": {"$sum": 1},
                    "blocked_count": {
                        "$sum": {"$cond": [{"$eq": ["$action", "blocked"]}, 1, 0]}
                    },
                    "latest": {"$max": "$timestamp"},
                }
            },
        ]
    ):
        attack_type = row["_id"]["attack_type"]
        details = attack_details.get(attack_type)
        if details is None:
            continue
        count = row["count"]
        severity = row["_id"].get("severity", "low").title()
        endpoint = row["_id"].get("endpoint", "")
        details["occurrences"] += count
        details["blocked_count"] += row["blocked_count"]
        details["latest"] = max(
            (value for value in (details["latest"], row["latest"]) if value),
            default=None,
        )
        details["severity_counts"][severity] = (
            details["severity_counts"].get(severity, 0) + count
        )
        endpoint_counts[attack_type][endpoint] = (
            endpoint_counts[attack_type].get(endpoint, 0) + count
        )
        if severity == "Critical":
            details["critical_count"] += count
    for attack_type, details in attack_details.items():
        if endpoint_counts[attack_type]:
            details["top_endpoint"] = max(
                endpoint_counts[attack_type],
                key=endpoint_counts[attack_type].get,
            )
    daily = {}
    daily_blocked_ids = {}
    for event in db.security_events.find(
        event_query, {"timestamp": 1, "action": 1, "request_id": 1}
    ):
        day = event["timestamp"].date().isoformat()
        daily_bucket = daily.setdefault(day, {"date": day, "attacks": 0, "blocked": 0})
        daily_bucket["attacks"] += 1
        if event.get("action") == "blocked":
            daily_blocked_ids.setdefault(day, set()).add(
                event.get("request_id") or str(event["_id"])
            )
    for metric in metrics:
        day = metric["date"].date().isoformat()
        daily_bucket = daily.setdefault(day, {"date": day, "attacks": 0, "blocked": 0})
        daily_bucket["requests"] = (
            daily_bucket.get("requests", 0) + metric.get("inspected", 0)
        )
    for day, request_ids in daily_blocked_ids.items():
        daily[day]["blocked"] = len(request_ids)
    recent = list(
        db.security_events.find(event_query).sort("timestamp", -1).limit(10)
    )
    return jsonify(
        range=range_id,
        total_requests_inspected=requests_inspected,
        total_attacks_detected=events_count,
        total_blocked_requests=blocked_count,
        total_open_incidents=open_incidents,
        sql_injection_count=attack_counts["sql_injection"],
        xss_attack_count=attack_counts["xss"],
        brute_force_attack_count=attack_counts["brute_force"],
        path_traversal_count=attack_counts["path_traversal"],
        attack_statistics=attack_counts,
        attack_details=attack_details,
        severity_statistics={key.title(): value for key, value in severity_statistics.items()},
        daily_statistics=[
            {**values, "requests": values.get("requests", 0)}
            for _, values in sorted(daily.items())
        ],
        recent_security_events=[serialize_event(event) for event in recent],
    )
