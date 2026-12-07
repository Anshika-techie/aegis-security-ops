import logging
import re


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
        "MongoDB %s failed (%s): %s",
        stage,
        type(error).__name__,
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
