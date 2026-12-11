from datetime import datetime, timezone
from uuid import uuid4


def record_security_event(
    collection,
    *,
    attack_type,
    source_ip,
    endpoint,
    method,
    reason,
    severity,
    action,
    status_code,
    request_id=None,
):
    event = {
        "attack_type": attack_type,
        "source_ip": source_ip,
        "endpoint": endpoint,
        "method": method,
        "timestamp": datetime.now(timezone.utc),
        "reason": reason,
        "severity": severity,
        "action": action,
        "status_code": status_code,
        "request_id": request_id or str(uuid4()),
    }
    result = collection.insert_one(event)
    event["_id"] = result.inserted_id
    return event


def serialize_event(event):
    timestamp = event["timestamp"]
    if timestamp.tzinfo is None:
        timestamp = timestamp.replace(tzinfo=timezone.utc)
    return {
        "id": str(event["_id"]),
        "requestId": event.get("request_id", str(event["_id"])),
        "attackType": event["attack_type"],
        "attackName": {
            "sql_injection": "SQL Injection",
            "xss": "Cross-Site Scripting",
            "brute_force": "Brute Force",
            "path_traversal": "Path Traversal",
            "abnormal_request_rate": "Abnormal Request Rate",
            "command_injection": "Command Injection",
            "ip_block": "Blocked IP",
        }.get(event["attack_type"], event["attack_type"].replace("_", " ").title()),
        "sourceIp": event["source_ip"],
        "endpoint": event["endpoint"],
        "method": event["method"],
        "timestamp": timestamp.isoformat(),
        "reason": event["reason"],
        "severity": event["severity"].title(),
        "action": event["action"].title(),
        "status": "Blocked" if event["action"] == "blocked" else "Detected",
        "responseCode": event["status_code"],
        "detector": event["attack_type"].replace("_", " ").title(),
        "rule": event["reason"],
        "description": event["reason"],
        "mitigation": "The request was rejected by the Aegis security middleware.",
        "sourceCountry": "Unresolved",
        "country": "Unresolved",
        "layer": "API gateway",
        "mitre": {
            "sql_injection": "T1190",
            "xss": "T1059.007",
            "brute_force": "T1110",
            "path_traversal": "T1083",
            "command_injection": "T1059",
        }.get(event["attack_type"], "N/A"),
        "userAgent": "Not retained",
    }
