from uuid import uuid4

from flask import abort, current_app, jsonify, request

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
    from datetime import datetime, timezone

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
            record_security_event(
                db.security_events,
                attack_type="brute_force",
                source_ip=request.remote_addr or "unknown",
                endpoint=request.url_rule.rule if request.url_rule else "/<unmatched>",
                method=request.method,
                reason="Request originated from an IP temporarily blocked after repeated failed logins",
                severity="high",
                action="blocked",
                status_code=429,
            )
            return jsonify(error="Too many failed login attempts; this IP is temporarily blocked."), 429

        detector_results = []
        for key, value in _request_values():
            detectors = (
                ("sql_injection", sql_injection.detect),
                ("xss", xss_detector.detect),
                ("path_traversal", path_traversal.detect),
            )
            for attack_type, detector in detectors:
                reason = detector(value)
                if reason:
                    detector_results.append((attack_type, reason))

        if detector_results:
            unique_findings = list(dict.fromkeys(detector_results))
            request_id = str(uuid4())
            for attack_type, reason in unique_findings:
                record_security_event(
                    db.security_events,
                    attack_type=attack_type,
                    source_ip=request.remote_addr or "unknown",
                    endpoint=request.url_rule.rule if request.url_rule else "/<unmatched>",
                    method=request.method,
                    reason=reason,
                    severity="critical" if attack_type in {"sql_injection", "path_traversal"} else "high",
                    action="blocked",
                    status_code=403,
                    request_id=request_id,
                )
            attack_type = unique_findings[0][0]
            return jsonify(error="Request blocked by security policy.", attackType=attack_type), 403
        return None
