import hashlib
import hmac
from datetime import datetime, timedelta, timezone


def account_fingerprint(email, secret):
    normalized = email.strip().lower().encode("utf-8")
    return hmac.new(secret.encode("utf-8"), normalized, hashlib.sha256).hexdigest()


def active_block(blocked_ips, ip_address, now=None):
    now = now or datetime.now(timezone.utc)
    block = blocked_ips.find_one({"ip_address": ip_address, "expires_at": {"$gt": now}})
    return block


def record_failed_login(db, ip_address, email, config):
    now = datetime.now(timezone.utc)
    fingerprint = account_fingerprint(email, config["JWT_SECRET_KEY"])
    db.login_attempts.insert_one(
        {
            "ip_address": ip_address,
            "account_hash": fingerprint,
            "succeeded": False,
            "timestamp": now,
            "expires_at": now + timedelta(days=30),
        }
    )

    window_start = now - timedelta(minutes=config["LOGIN_ATTEMPT_WINDOW_MINUTES"])
    ip_failures = db.login_attempts.count_documents(
        {"ip_address": ip_address, "succeeded": False, "timestamp": {"$gte": window_start}}
    )
    account_failures = db.login_attempts.count_documents(
        {
            "account_hash": fingerprint,
            "succeeded": False,
            "timestamp": {"$gte": window_start},
        }
    )
    rule = db.detection_rules.find_one({"rule_id": "brute_force"})
    rule_enabled = rule.get("enabled", True) if rule else True
    limit = rule.get("threshold", config["LOGIN_MAX_FAILED_ATTEMPTS"]) if rule else config["LOGIN_MAX_FAILED_ATTEMPTS"]
    blocked = bool(rule_enabled and (ip_failures >= limit or account_failures >= limit))
    if blocked:
        system_settings = db.system_settings.find_one({"_id": "global"}) or {}
        settings = system_settings.get("settings", {})
        block_duration = settings.get(
            "ipBlockDurationMinutes",
            config["IP_BLOCK_DURATION_MINUTES"],
        )
        db.blocked_ips.update_one(
            {"ip_address": ip_address},
            {
                "$set": {
                    "ip_address": ip_address,
                    "reason": "Repeated failed authentication attempts",
                    "created_at": now,
                    "expires_at": now + timedelta(minutes=block_duration),
                    "block_type": "automatic",
                }
            },
            upsert=True,
        )
    return blocked


def record_successful_login(db, ip_address, email, config):
    now = datetime.now(timezone.utc)
    db.login_attempts.insert_one(
        {
            "ip_address": ip_address,
            "account_hash": account_fingerprint(email, config["JWT_SECRET_KEY"]),
            "succeeded": True,
            "timestamp": now,
            "expires_at": now + timedelta(days=30),
        }
    )
