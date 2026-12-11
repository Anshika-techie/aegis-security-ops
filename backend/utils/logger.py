import logging
import re


def classify_mongodb_error(error):
    detail = str(error).lower()

    if any(
        marker in detail
        for marker in (
            "certificate_verify_failed",
            "certificate verify failed",
            "unable to get local issuer",
            "certificate has expired",
            "certificate is not yet valid",
        )
    ):
        return "certificate verification"

    if any(
        marker in detail
        for marker in (
            "dns",
            "getaddrinfo failed",
            "name or service not known",
            "no such host",
            "nodename nor servname",
        )
    ):
        return "DNS resolution"

    if (
        getattr(error, "code", None) == 18
        or "authentication failed" in detail
        or "authenticationfailure" in type(error).__name__.lower()
    ):
        return "authentication"

    if any(
        marker in detail
        for marker in (
            "tls",
            "ssl",
            "handshake",
        )
    ):
        return "TLS handshake"

    if any(
        marker in detail
        for marker in (
            "connection refused",
            "connection reset",
            "network is unreachable",
            "connection timed out",
            "timed out",
            "socket",
        )
    ):
        return "network connectivity"

    if (
        "serverselection" in type(error).__name__.lower()
        or "server selection" in detail
    ):
        return "server selection"

    return "MongoDB operation"


def redact_mongodb_error(message, uri):
    if uri:
        message = message.replace(uri, "<redacted MongoDB URI>")
    message = re.sub(
        r"(?i)mongodb(?:\+srv)?://[^\s,'\"<>]+",
        "<redacted MongoDB URI>",
        message,
    )
    message = re.sub(
        r"(?i)\b(password|passwd|pwd)\b\s*([=:])\s*[^,\s'\"}]+",
        r"\1\2<redacted>",
        message,
    )
    return message


def log_mongodb_failure(logger, stage, error, uri):
    detail = redact_mongodb_error(str(error), uri)
    logger.error(
        "MongoDB %s failed (type=%s, category=%s): %s",
        stage,
        type(error).__name__,
        classify_mongodb_error(error),
        detail,
    )


def configure_logging(app):
    handler = logging.StreamHandler()
    handler.setFormatter(
        logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s")
    )
    app.logger.handlers.clear()
    app.logger.addHandler(handler)
    app.logger.setLevel(logging.INFO)
