import re
from urllib.parse import unquote

_COMMAND_PATTERNS = (
    re.compile(r"(?:;|&&|\|\|)\s*(?:cat|curl|wget|whoami|id|uname|ping|nc|netcat|bash|sh|powershell|cmd)(?:\s|$)", re.I),
    re.compile(r"\|\s*(?:cat|curl|wget|whoami|id|uname|nc|netcat|bash|sh|powershell|cmd)(?:\s|$)", re.I),
    re.compile(r"\$\([^)]*(?:cat|curl|wget|whoami|id|uname|bash|sh|powershell|cmd)", re.I),
    re.compile(r"`[^`]*(?:cat|curl|wget|whoami|id|uname|bash|sh|powershell|cmd)[^`]*`", re.I),
)


def detect(value):
    if not isinstance(value, str):
        return None
    candidate = value
    for _ in range(3):
        decoded = unquote(candidate)
        if decoded == candidate:
            break
        candidate = decoded
    if any(pattern.search(candidate) for pattern in _COMMAND_PATTERNS):
        return "Shell command chaining or execution syntax detected in a request value"
    return None
