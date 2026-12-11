from datetime import datetime, timedelta, timezone
from uuid import uuid4

from flask import abort, current_app, jsonify, request
from pymongo import ReturnDocument

from backend.security import command_injection
from backend.models.event_model import record_security_event
from backend.security import path_traversal, sql_injection, xss_detector

_SENSITIVE_KEYS = {
    "password",
    "current_password",
    "new_password",
    "confirm_password",
    "token",
    "access_token",
    "authorization",
    "cookie",
    "secret",
}


def _inspect_values(value, key=""):
    if key.lower() in _SENSITIVE_KEYS:
        return []
    findings = []
    stack = [(value, key, 0)]
    visited = 0
    while stack:
        current, current_key, depth = stack.pop()
        visited += 1
        if visited > 10000 or depth > 32:
            abort(400, description="Request body structure is too complex.")
        if current_key.lower() in _SENSITIVE_KEYS:
            continue
        if isinstance(current, str):
            findings.append((current_key, current))
        elif isinstance(current, dict):
            stack.extend(
                (child_value, str(child_key), depth + 1)
                for child_key, child_value in current.items()
            )
        elif isinstance(current, (list, tuple)):
            stack.extend((child, current_key, depth + 1) for child in current)
    return findings


def _request_values():
    values = [("path", request.path)]
    for key in request.args:
        if key.lower() not in _SENSITIVE_KEYS:
            values.extend((key, item) for item in request.args.getlist(key))

    if request.is_json:
        try:
            values.extend(_inspect_values(request.get_json(silent=True)))
        except RecursionError:
            abort(400, description="Request body structure is too complex.")
    elif request.mimetype == "application/x-www-form-urlencoded":
        for key in request.form:
            if key.lower() not in _SENSITIVE_KEYS:
                values.extend((key, item) for item in request.form.getlist(key))
    return values


def _increment_request_count(db):
    if request.method == "OPTIONS" or request.path == "/api/health":
        return
    if request.method == "GET" and request.path in {
        "/api/security/stats",
        "/api/security/events",
    }:
        return
    now = datetime.now(timezone.utc)
    hour = now.replace(minute=0, second=0, microsecond=0)
    bucket = hour.isoformat()
    db.request_metrics.update_one(
        {"_id": bucket},
        {"$inc": {"inspected": 1}, "$set": {"date": hour}},
        upsert=True,
    )


def _check_request_rate(db):
    rule = db.detection_rules.find_one({"rule_id": "abnormal_request_rate"})
    if rule is not None and not rule.get("enabled", True):
        return None

    threshold = rule.get("threshold", 120) if rule else 120
    window_seconds = rule.get("window_seconds", 60) if rule else 60
    now = datetime.now(timezone.utc)
    window_start = int(now.timestamp()) // window_seconds * window_seconds
    source_ip = request.remote_addr or "unknown"
    window_id = f"{source_ip}:{window_start}"
    result = db.request_rate_windows.find_one_and_update(
        {"_id": window_id},
        {
            "$inc": {"count": 1},
            "$setOnInsert": {
                "source_ip": source_ip,
                "window_start": datetime.fromtimestamp(window_start, timezone.utc),
                "expires_at": datetime.fromtimestamp(
                    window_start + window_seconds * 2,
                    timezone.utc,
                ),
            },
        },
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    if result["count"] <= threshold:
        return None

    first_alert = db.request_rate_windows.find_one_and_update(
        {"_id": window_id, "alerted": {"$ne": True}},
        {"$set": {"alerted": True}},
        return_document=ReturnDocument.AFTER,
    )
    if first_alert:
        record_security_event(
            db.security_events,
            attack_type="abnormal_request_rate",
            source_ip=source_ip,
            endpoint=request.url_rule.rule if request.url_rule else "/<unmatched>",
            method=request.method,
            reason=f"Request rate exceeded {threshold} requests per {window_seconds} seconds",
            severity=rule.get("severity", "high") if rule else "high",
            action="blocked",
            status_code=429,
        )
    return jsonify(error="Request rate limit exceeded."), 429


def install_security_middleware(app):
    @app.before_request
    def inspect_request():
        if request.method == "OPTIONS" or request.path == "/api/health":
            return None
        db = current_app.extensions["mongo_db"]
        _increment_request_count(db)

        from backend.security.brute_force import active_block

        block = active_block(db.blocked_ips, request.remote_addr or "unknown")
        if block:
            is_admin_block = block.get("block_type") == "admin"
            record_security_event(
                db.security_events,
                attack_type="ip_block" if is_admin_block else "brute_force",
                source_ip=request.remote_addr or "unknown",
                endpoint=request.url_rule.rule if request.url_rule else "/<unmatched>",
                method=request.method,
                reason=block.get(
                    "reason",
                    "Request originated from an IP temporarily blocked after repeated failed logins",
                ),
                severity="high",
                action="blocked",
                status_code=429,
            )
            return jsonify(error="Too many failed login attempts; this IP is temporarily blocked."), 429

        rate_response = _check_request_rate(db)
        if rate_response is not None:
            return rate_response

        detector_results = []
        rule_ids = {
            "sql_injection": "sql_injection",
            "xss": "xss",
            "path_traversal": "path_traversal",
            "command_injection": "command_injection",
        }
        rules = {
            rule["rule_id"]: rule
            for rule in db.detection_rules.find({"rule_id": {"$in": list(rule_ids.values())}})
        }
        for key, value in _request_values():
            detectors = (
                ("sql_injection", sql_injection.detect),
                ("xss", xss_detector.detect),
                ("path_traversal", path_traversal.detect),
                ("command_injection", command_injection.detect),
            )
            for attack_type, detector in detectors:
                rule = rules.get(rule_ids[attack_type])
                if rule is not None and not rule.get("enabled", True):
                    continue
                reason = detector(value)
                if reason:
                    detector_results.append((attack_type, reason, rule))

        if detector_results:
            unique_findings = {}
            for attack_type, reason, rule in detector_results:
                unique_findings.setdefault(attack_type, (reason, rule))
            request_id = str(uuid4())
            for attack_type, (reason, rule) in unique_findings.items():
                record_security_event(
                    db.security_events,
                    attack_type=attack_type,
                    source_ip=request.remote_addr or "unknown",
                    endpoint=request.url_rule.rule if request.url_rule else "/<unmatched>",
                    method=request.method,
                    reason=reason,
                    severity=(
                        rule.get("severity")
                        if rule
                        else "critical" if attack_type in {"sql_injection", "path_traversal"} else "high"
                    ),
                    action="blocked",
                    status_code=403,
                    request_id=request_id,
                )
            attack_type = next(iter(unique_findings))
            return jsonify(error="Request blocked by security policy.", attackType=attack_type), 403
        return None
