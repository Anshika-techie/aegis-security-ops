import posixpath
import re
from urllib.parse import unquote


_TRAVERSAL_SEGMENT = re.compile(r"(?:^|[\\/])\.\.(?:[\\/]|$)")
_SENSITIVE_PATH = re.compile(
    r"(?:^|[\\/])(?:etc[\\/]passwd|windows[\\/]win\.ini|\.env|id_rsa)(?:$|[\\/])",
    re.IGNORECASE,
)


def _decode_path(value):
    if not isinstance(value, str):
        return ""
    normalized = value
    for _ in range(2):
        decoded = unquote(normalized)
        if decoded == normalized:
            break
        normalized = decoded
    return normalized.replace("\\", "/")


def normalize_path(value):
    """Decode common URL encodings and canonicalize separators without filesystem access."""
    return posixpath.normpath(_decode_path(value))


def detect(value):
    decoded = _decode_path(value)
    normalized = posixpath.normpath(decoded)
    if _TRAVERSAL_SEGMENT.search(decoded) or _TRAVERSAL_SEGMENT.search(normalized):
        return "parent-directory traversal sequence"
    if _SENSITIVE_PATH.search(decoded) or _SENSITIVE_PATH.search(normalized):
        return "sensitive file path"
    return None
