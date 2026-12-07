import html
import re
from urllib.parse import unquote


_PATTERNS = (
    (re.compile(r"<\s*script\b", re.IGNORECASE), "script element"),
    (re.compile(r"\bon[a-z]{3,}\s*=", re.IGNORECASE), "HTML event handler"),
    (re.compile(r"\bjavascript\s*:", re.IGNORECASE), "javascript URL"),
    (re.compile(r"<\s*(?:iframe|object|embed|svg|math)\b", re.IGNORECASE), "active HTML element"),
    (re.compile(r"<[^>]+\s(?:src|href)\s*=\s*['\"]?\s*data:text/html", re.IGNORECASE), "HTML data URL"),
)


def detect(value):
    """Detect common active-content payloads after bounded decoding."""
    if not isinstance(value, str):
        return None
    candidate = value
    for _ in range(2):
        decoded = html.unescape(unquote(candidate))
        if decoded == candidate:
            break
        candidate = decoded
    for pattern, reason in _PATTERNS:
        if pattern.search(candidate):
            return reason
    return None
