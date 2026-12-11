from datetime import datetime, timedelta, timezone

import mongomock
import pytest

from backend.app import create_app
from backend.manage_admin import bootstrap_admin
from backend.utils.logger import (
    classify_mongodb_error,
    log_mongodb_failure,
    redact_mongodb_error,
)


def test_mongodb_diagnostics_redact_uri_credentials():
    uri = "mongodb+srv://aegis-user:example%40password@cluster.example.mongodb.net/aegis"
    message = redact_mongodb_error(f"authentication failed for {uri}", uri)
    assert "example%40password" not in message
    assert "aegis-user" not in message
    assert "<redacted MongoDB URI>" in message


@pytest.mark.parametrize(
    ("message", "error_type", "expected_category"),
    [
        ("TLSV1_ALERT_INTERNAL_ERROR", "ServerSelectionTimeoutError", "TLS handshake"),
        ("CERTIFICATE_VERIFY_FAILED", "SSLError", "certificate verification"),
        ("getaddrinfo failed", "ServerSelectionTimeoutError", "DNS resolution"),
        ("connection timed out", "ServerSelectionTimeoutError", "network connectivity"),
        ("No suitable servers found", "ServerSelectionTimeoutError", "server selection"),
        ("Authentication failed", "OperationFailure", "authentication"),
    ],
)
def test_mongodb_failure_diagnostic_categories(message, error_type, expected_category):
    error = type(error_type, (Exception,), {})(message)
    assert classify_mongodb_error(error) == expected_category


def test_mongodb_failure_log_redacts_uri_and_identifies_tls(caplog):
    import logging

    uri = "mongodb+srv://aegis-user:example-password@cluster.example.mongodb.net/aegis"
    logger = logging.getLogger("test.mongodb")
    error = RuntimeError(f"TLSV1_ALERT_INTERNAL_ERROR while connecting to {uri}")

    with caplog.at_level(logging.ERROR, logger="test.mongodb"):
        log_mongodb_failure(logger, "ping", error, uri)

    assert "category=TLS handshake" in caplog.text
    assert "example-password" not in caplog.text
    assert "aegis-user" not in caplog.text


def test_missing_mongodb_uri_fails_instead_of_using_local_default():
    with pytest.raises(RuntimeError, match="MONGODB_URI is missing"):
        create_app(
            {
                "SECRET_KEY": "test-secret-key-with-sufficient-entropy",
                "JWT_SECRET_KEY": "test-jwt-secret-key-with-sufficient-entropy",
                "MONGO_URI": None,
            }
        )


@pytest.fixture
def app():
    client = mongomock.MongoClient()
    return create_app(
        {
            "TESTING": True,
            "SECRET_KEY": "test-secret-key-with-sufficient-entropy",
            "JWT_SECRET_KEY": "test-jwt-secret-key-with-sufficient-entropy",
            "MONGO_CLIENT": client,
            "MONGO_DB_NAME": "aegis_test",
            "LOGIN_MAX_FAILED_ATTEMPTS": 2,
            "LOGIN_ATTEMPT_WINDOW_MINUTES": 15,
            "IP_BLOCK_DURATION_MINUTES": 15,
            "SECURITY_EVENT_RETENTION_DAYS": 180,
        }
    )


@pytest.fixture
def client(app):
    return app.test_client()


def register(client, name="Test Analyst", email="test@example.com", password="LongPassword9!"):
    return client.post(
        "/api/auth/register",
        json={"name": name, "email": email, "password": password},
    )


def test_registration_hashes_password_and_returns_token(client, app):
    response = register(client)
    assert response.status_code == 201
    result = response.get_json()
    assert result["access_token"]
    user = app.extensions["mongo_db"].users.find_one({"email": "test@example.com"})
    assert user["password_hash"] != "LongPassword9!"
    assert "password" not in user


def test_registration_cannot_assign_admin_role(client, app):
    response = client.post(
        "/api/auth/register",
        json={
            "name": "Self Promoting",
            "email": "self@example.com",
            "password": "LongPassword9!",
            "role": "admin",
        },
    )
    assert response.status_code == 201
    user = app.extensions["mongo_db"].users.find_one({"email": "self@example.com"})
    assert user["role"] == "analyst"


def test_duplicate_registration_is_rejected(client):
    assert register(client).status_code == 201
    assert register(client).status_code == 409


def test_registration_validates_input(client):
    response = client.post(
        "/api/auth/register",
        json={"name": "A", "email": "not-an-email", "password": "short"},
    )
    assert response.status_code == 400


def test_login_and_jwt_protected_identity(client):
    register(client)
    response = client.post(
        "/api/auth/login",
        json={"email": "TEST@example.com", "password": "LongPassword9!"},
    )
    assert response.status_code == 200
    token = response.get_json()["access_token"]
    identity = client.get(
        "/api/auth/me", headers={"Authorization": f"Bearer {token}"}
    )
    assert identity.status_code == 200
    assert identity.get_json()["user"]["email"] == "test@example.com"


def test_protected_endpoint_requires_valid_jwt(client):
    assert client.get("/api/security/events").status_code == 401


def test_admin_user_management_is_role_protected_and_audited(client, app):
    registration = register(client, email="analyst@example.com")
    analyst_id = registration.get_json()["user"]["id"]
    assert client.get("/api/admin/users").status_code == 401
    assert client.get(
        "/api/admin/users",
        headers={"Authorization": f"Bearer {registration.get_json()['access_token']}"},
    ).status_code == 403

    admin, created = bootstrap_admin(
        app.extensions["mongo_db"],
        "operator@example.com",
        "Operations Admin",
        "AdminPassword9!",
    )
    assert created is True
    admin_login = client.post(
        "/api/auth/login",
        json={"email": "operator@example.com", "password": "AdminPassword9!"},
    )
    token = admin_login.get_json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    listing = client.get("/api/admin/users", headers=headers)
    assert listing.status_code == 200
    assert len(listing.get_json()["users"]) == 2
    assert listing.get_json()["active_count"] == 2
    assert all("password_hash" not in user for user in listing.get_json()["users"])

    changed = client.patch(
        f"/api/admin/users/{analyst_id}/role",
        json={"role": "admin"},
        headers=headers,
    )
    assert changed.status_code == 200
    assert changed.get_json()["user"]["role"] == "admin"
    assert client.patch(
        f"/api/admin/users/{admin['id']}/role",
        json={"role": "analyst"},
        headers=headers,
    ).status_code == 409
    logs = client.get("/api/admin/audit-logs", headers=headers).get_json()["audit_logs"]
    assert any(log["action"] == "user.role_changed" for log in logs)


def test_admin_bootstrap_promotes_existing_account_without_replacing_password(client, app):
    register(client, email="existing@example.com")
    user, created = bootstrap_admin(
        app.extensions["mongo_db"],
        "existing@example.com",
    )
    assert created is False
    assert user["role"] == "admin"
    login = client.post(
        "/api/auth/login",
        json={"email": "existing@example.com", "password": "LongPassword9!"},
    )
    assert login.status_code == 200


def test_profile_and_settings_are_persisted_for_the_authenticated_user(client, app):
    registration = register(client)
    headers = {"Authorization": f"Bearer {registration.get_json()['access_token']}"}
    profile = client.patch(
        "/api/auth/me",
        json={"name": "Updated Analyst", "title": "Incident Responder", "location": "London"},
        headers=headers,
    )
    assert profile.status_code == 200
    assert profile.get_json()["user"]["title"] == "Incident Responder"
    assert app.extensions["mongo_db"].users.find_one({"email": "test@example.com"})["name"] == "Updated Analyst"

    settings = {
        "notifications": {"critical": True, "dailyDigest": False},
        "detection": {"autoBlock": True},
        "defaults": {"range": "7d", "density": "compact"},
    }
    saved = client.put("/api/auth/settings", json={"settings": settings}, headers=headers)
    assert saved.status_code == 200
    assert client.get("/api/auth/settings", headers=headers).get_json()["settings"] == settings


def test_inactive_account_cannot_use_an_existing_jwt(client, app):
    registration = register(client)
    user_id = registration.get_json()["user"]["id"]
    app.extensions["mongo_db"].users.update_one(
        {"email": "test@example.com"}, {"$set": {"is_active": False}}
    )
    response = client.get(
        "/api/security/stats",
        headers={"Authorization": f"Bearer {registration.get_json()['access_token']}"},
    )
    assert response.status_code == 401


def test_request_metrics_exclude_health_preflight_and_dashboard_polling(client, app):
    registration = register(client)
    headers = {"Authorization": f"Bearer {registration.get_json()['access_token']}"}
    assert client.get("/api/health").status_code == 200
    assert client.options("/api/security/stats").status_code == 200
    assert client.get("/api/security/stats", headers=headers).status_code == 200
    events = client.get("/api/security/events", headers=headers)
    assert events.status_code == 200
    assert events.get_json()["total"] == 0
    metrics = list(app.extensions["mongo_db"].request_metrics.find({}))
    assert sum(metric["inspected"] for metric in metrics) == 1


def test_vite_localhost_origins_are_allowed(client):
    for origin in ("http://localhost:5173", "http://127.0.0.1:5173"):
        response = client.get("/api/health", headers={"Origin": origin})
        assert response.headers["Access-Control-Allow-Origin"] == origin


def test_analyst_cannot_access_admin_endpoints(client):
    token = register(client).get_json()["access_token"]
    response = client.get(
        "/api/admin/blocked-ips",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 403


def test_failed_logins_create_temporary_ip_block_and_security_event(client, app):
    register(client)
    for attempt in range(2):
        response = client.post(
            "/api/auth/login",
            json={"email": "test@example.com", "password": f"wrong-{attempt}"},
            environ_overrides={"REMOTE_ADDR": "198.51.100.24"},
        )
    assert response.status_code == 429
    assert app.extensions["mongo_db"].blocked_ips.count_documents(
        {"ip_address": "198.51.100.24"}
    ) == 1
    event = app.extensions["mongo_db"].security_events.find_one(
        {"attack_type": "brute_force"}
    )
    assert event["action"] == "blocked"
    assert event["status_code"] == 429
    assert "wrong-" not in str(event)
    attempts = list(app.extensions["mongo_db"].login_attempts.find({}))
    assert all(attempt["account_hash"] for attempt in attempts)
    assert all("password" not in attempt for attempt in attempts)


def test_one_failed_attempt_does_not_block_a_valid_login(client):
    register(client)
    client.post(
        "/api/auth/login",
        json={"email": "test@example.com", "password": "incorrect"},
        environ_overrides={"REMOTE_ADDR": "198.51.100.26"},
    )
    response = client.post(
        "/api/auth/login",
        json={"email": "test@example.com", "password": "LongPassword9!"},
        environ_overrides={"REMOTE_ADDR": "198.51.100.26"},
    )
    assert response.status_code == 200


def test_legitimate_request_is_allowed_and_inspected(client, app):
    response = register(client, name="Jordan Analyst")
    assert response.status_code == 201
    assert app.extensions["mongo_db"].request_metrics.count_documents({}) >= 1
    assert app.extensions["mongo_db"].security_events.count_documents({}) == 0


def test_statistics_are_derived_from_events_and_distinct_blocked_requests(client):
    registration = register(client)
    token = registration.get_json()["access_token"]
    blocked = client.post(
        "/api/auth/register",
        json={
            "name": "<script>alert(1)</script> OR 1=1",
            "email": "malicious@example.com",
            "password": "LongPassword9!",
        },
    )
    assert blocked.status_code == 403

    response = client.get(
        "/api/security/stats?range=30d",
        headers={"Authorization": f"Bearer {token}"},
    )
    stats = response.get_json()
    assert response.status_code == 200
    assert stats["total_attacks_detected"] == 2
    assert stats["total_blocked_requests"] == 1
    assert stats["sql_injection_count"] == 1
    assert stats["xss_attack_count"] == 1
    assert stats["attack_details"]["sql_injection"]["blocked_count"] == 1
    assert stats["total_requests_inspected"] == 2


def test_expired_ip_blocks_do_not_deny_legitimate_users(client, app):
    registration = register(client)
    token = registration.get_json()["access_token"]
    app.extensions["mongo_db"].blocked_ips.insert_one(
        {
            "ip_address": "198.51.100.25",
            "reason": "Expired test block",
            "created_at": datetime.now(timezone.utc) - timedelta(minutes=20),
            "expires_at": datetime.now(timezone.utc) - timedelta(minutes=5),
        }
    )
    response = client.get(
        "/api/security/events",
        headers={"Authorization": f"Bearer {token}"},
        environ_overrides={"REMOTE_ADDR": "198.51.100.25"},
    )
    assert response.status_code == 200
