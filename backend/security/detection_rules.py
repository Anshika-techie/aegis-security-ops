from datetime import datetime, timezone


DEFAULT_RULES = (
    {
        "rule_id": "sql_injection",
        "name": "SQL injection",
        "category": "sql_injection",
        "description": "Detects SQL injection patterns in inspected HTTP request values.",
        "enabled": True,
        "severity": "critical",
        "threshold": None,
    },
    {
        "rule_id": "xss",
        "name": "Cross-site scripting",
        "category": "xss",
        "description": "Detects script and active-content payloads in HTTP request values.",
        "enabled": True,
        "severity": "high",
        "threshold": None,
    },
    {
        "rule_id": "path_traversal",
        "name": "Path traversal",
        "category": "path_traversal",
        "description": "Detects traversal and sensitive-file access patterns in request values.",
        "enabled": True,
        "severity": "critical",
        "threshold": None,
    },
    {
        "rule_id": "brute_force",
        "name": "Brute-force login",
        "category": "brute_force",
        "description": "Blocks repeated failed authentication attempts within the configured window.",
        "enabled": True,
        "severity": "high",
        "threshold": 8,
    },
    {
        "rule_id": "abnormal_request_rate",
        "name": "Abnormal request rate",
        "category": "abnormal_request_rate",
        "description": "Blocks an IP after it exceeds the number of requests allowed per rolling window.",
        "enabled": True,
        "severity": "high",
        "threshold": 120,
        "window_seconds": 60,
    },
    {
        "rule_id": "command_injection",
        "name": "Command injection",
        "category": "command_injection",
        "description": "Detects shell command chaining and execution syntax in request values.",
        "enabled": True,
        "severity": "critical",
        "threshold": None,
    },
)


def seed_detection_rules(collection, failed_login_threshold):
    now = datetime.now(timezone.utc)
    for default in DEFAULT_RULES:
        rule = dict(default)
        if rule["rule_id"] == "brute_force":
            rule["threshold"] = failed_login_threshold
        rule["created_at"] = now
        rule["updated_at"] = now
        collection.update_one(
            {"rule_id": rule["rule_id"]},
            {"$setOnInsert": rule},
            upsert=True,
        )

