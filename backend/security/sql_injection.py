import re


_PATTERNS = (
    (re.compile(r"\bunion\s+(?:all\s+)?select\b", re.IGNORECASE), "UNION SELECT expression"),
    (re.compile(r"\b(?:drop|truncate|alter)\s+(?:table|database)\b", re.IGNORECASE), "destructive SQL statement"),
    (re.compile(r"\b(?:insert\s+into|delete\s+from|update\s+\w+\s+set)\b", re.IGNORECASE), "SQL data manipulation statement"),
    (re.compile(r"\b(?:or|and)\s+(?:\d+\s*=\s*\d+|['\"]?[\w-]+['\"]?\s*=\s*['\"]?[\w-]+['\"]?)", re.IGNORECASE), "SQL tautology"),
    (re.compile(r"(?:--|/\*|\*/|;\s*(?:select|insert|update|delete|drop)\b|#\s*$)", re.IGNORECASE), "SQL comment or statement separator"),
    (re.compile(r"\b(?:sleep|benchmark|pg_sleep|waitfor\s+delay)\s*\(", re.IGNORECASE), "time-based SQL expression"),
)


def detect(value):
    """Return a short detection reason, or None for ordinary input."""
    if not isinstance(value, str):
        return None
    for pattern, reason in _PATTERNS:
        if pattern.search(value):
            return reason
    return None
