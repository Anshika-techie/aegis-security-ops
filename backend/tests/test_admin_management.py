import mongomock
import pytest

from backend.app import create_app
from backend.manage_admin import bootstrap_admin


@pytest.fixture
def application():
    mongo_client = mongomock.MongoClient()
    app = create_app(
        {
            "TESTING": True,
            "SECRET_KEY": "admin-management-secret-with-sufficient-entropy",
            "JWT_SECRET_KEY": "admin-management-jwt-with-sufficient-entropy",
            "MONGO_CLIENT": mongo_client,
            "MONGO_DB_NAME": "aegis_admin_management_test",
            "LOGIN_MAX_FAILED_ATTEMPTS": 3,
            "IP_BLOCK_DURATION_MINUTES": 15,
            "SECURITY_EVENT_RETENTION_DAYS": 180,
        }
    )
    db = app.extensions["mongo_db"]
    admin, _ = bootstrap_admin(
        db,
        "admin@example.com",
        "Project Admin",
        "AdminPassword9!",
    )
    return app, admin


@pytest.fixture
def api(application):
    app, admin = application
    client = app.test_client()
    admin_login = client.post(
        "/api/auth/login",
        json={"email": "admin@example.com", "password": "AdminPassword9!"},
    )
    analyst_registration = client.post(
        "/api/auth/register",
        json={
            "name": "Project Analyst",
            "email": "analyst@example.com",
            "password": "AnalystPassword9!",
        },
    )
    assert admin_login.status_code == 200
    assert analyst_registration.status_code == 201
    return {
        "app": app,
        "client": client,
        "admin": {"Authorization": f"Bearer {admin_login.get_json()['access_token']}"},
        "analyst": {"Authorization": f"Bearer {analyst_registration.get_json()['access_token']}"},
    }


def test_admin_can_manage_rules_settings_ip_blocks_intelligence_and_audit(api):
    client = api["client"]
    admin = api["admin"]

    rules = client.get("/api/admin/detection-rules", headers=admin)
    assert rules.status_code == 200
    assert {rule["ruleId"] for rule in rules.get_json()["rules"]} >= {
        "abnormal_request_rate",
        "command_injection",
    }
    changed_rule = client.patch(
        "/api/admin/detection-rules/abnormal_request_rate",
        headers=admin,
        json={"enabled": True, "threshold": 17, "windowSeconds": 45, "severity": "medium"},
    )
    assert changed_rule.status_code == 200
    assert changed_rule.get_json()["rule"]["threshold"] == 17
    persisted_rule = api["app"].extensions["mongo_db"].detection_rules.find_one(
        {"rule_id": "abnormal_request_rate"}
    )
    assert persisted_rule["window_seconds"] == 45

    settings = client.put(
        "/api/admin/system-settings",
        headers=admin,
        json={"settings": {"ipBlockDurationMinutes": 25}},
    )
    assert settings.status_code == 200
    assert client.get("/api/admin/system-settings", headers=admin).get_json()["settings"][
        "ipBlockDurationMinutes"
    ] == 25
    assert client.patch(
        "/api/admin/detection-rules/brute_force",
        headers=admin,
        json={"enabled": True, "threshold": 1, "severity": "high"},
    ).status_code == 200
    failed_login = client.post(
        "/api/auth/login",
        json={"email": "not-registered@example.com", "password": "WrongPassword9!"},
        environ_overrides={"REMOTE_ADDR": "198.51.100.77"},
    )
    assert failed_login.status_code == 429
    automatic_block = api["app"].extensions["mongo_db"].blocked_ips.find_one(
        {"ip_address": "198.51.100.77"}
    )
    block_seconds = (
        automatic_block["expires_at"] - automatic_block["created_at"]
    ).total_seconds()
    assert block_seconds == 25 * 60

    blocked = client.post(
        "/api/admin/blocked-ips",
        headers=admin,
        json={"ipAddress": "203.0.113.25", "reason": "Repeated suspicious requests", "durationMinutes": 20},
    )
    assert blocked.status_code == 201
    middleware_response = client.get(
        "/api/auth/me",
        environ_overrides={"REMOTE_ADDR": "203.0.113.25"},
    )
    assert middleware_response.status_code == 429
    unblocked = client.delete(
        "/api/admin/blocked-ips/203.0.113.25",
        headers=admin,
    )
    assert unblocked.status_code == 200

    entry = client.post(
        "/api/admin/intelligence",
        headers=admin,
        json={
            "value": "malicious.example",
            "type": "domain",
            "source": "Analyst report",
            "description": "Suspicious domain entry",
            "confidence": 80,
            "tags": ["phishing"],
        },
    )
    assert entry.status_code == 201
    entry_id = entry.get_json()["entry"]["id"]
    assert client.get("/api/intelligence?q=malicious", headers=admin).get_json()["total"] == 1
    analyst_entries = client.get("/api/intelligence?q=malicious", headers=api["analyst"])
    assert analyst_entries.status_code == 200
    assert analyst_entries.get_json()["total"] == 1
    assert client.patch(
        f"/api/admin/intelligence/{entry_id}",
        headers=admin,
        json={
            "value": "malicious.example",
            "type": "domain",
            "source": "Updated report",
            "description": "Updated entry",
            "confidence": 90,
            "tags": ["phishing", "confirmed"],
        },
    ).status_code == 200

    audit = client.get("/api/admin/audit-logs?limit=100", headers=admin)
    assert audit.status_code == 200
    actions = {entry["action"] for entry in audit.get_json()["audit_logs"]}
    assert {
        "detection_rule.updated",
        "system_settings.updated",
        "ip.blocked",
        "ip.unblocked",
        "threat_intelligence.created",
        "threat_intelligence.updated",
    } <= actions

    assert client.delete(
        f"/api/admin/intelligence/{entry_id}",
        headers=admin,
    ).status_code == 200
    assert client.get("/api/intelligence?q=malicious", headers=api["analyst"]).get_json()["total"] == 0


def test_analyst_is_denied_admin_management_and_admin_audit_routes(api):
    client = api["client"]
    analyst = api["analyst"]
    requests = [
        ("GET", "/api/admin/detection-rules", None),
        ("PATCH", "/api/admin/detection-rules/command_injection", {"enabled": False}),
        ("GET", "/api/admin/system-settings", None),
        ("PUT", "/api/admin/system-settings", {"settings": {"ipBlockDurationMinutes": 5}}),
        ("POST", "/api/admin/blocked-ips", {"ipAddress": "203.0.113.9", "reason": "test", "durationMinutes": 5}),
        ("DELETE", "/api/admin/blocked-ips/203.0.113.9", None),
        ("POST", "/api/admin/intelligence", {"value": "blocked.example", "type": "domain"}),
        ("GET", "/api/admin/audit-logs", None),
    ]
    for method, path, body in requests:
        response = client.open(path, method=method, headers=analyst, json=body)
        assert response.status_code == 403, (method, path, response.get_json())


def test_admin_user_filters_and_both_roles_can_load_monitoring_data(api):
    client = api["client"]
    admin = api["admin"]
    analyst = api["analyst"]
    filtered = client.get(
        "/api/admin/users?q=analyst&role=analyst&active=true",
        headers=admin,
    )
    assert filtered.status_code == 200
    assert [user["email"] for user in filtered.get_json()["users"]] == ["analyst@example.com"]
    assert client.get("/api/security/stats?range=7d", headers=admin).status_code == 200
    assert client.get("/api/security/stats?range=7d", headers=analyst).status_code == 200
    assert client.get("/api/security/events?limit=20", headers=analyst).status_code == 200


def test_unauthenticated_management_requests_require_authentication(api):
    client = api["client"]
    assert client.get("/api/admin/detection-rules").status_code == 401
    assert client.put(
        "/api/admin/system-settings",
        json={"settings": {"ipBlockDurationMinutes": 30}},
    ).status_code == 401
    assert client.get("/api/admin/audit-logs").status_code == 401


def test_report_snapshots_are_persisted_and_scoped_by_role(api):
    client = api["client"]
    admin = api["admin"]
    analyst = api["analyst"]

    admin_report = client.post(
        "/api/reports",
        headers=admin,
        json={"type": "overview", "range": "7d"},
    )
    analyst_report = client.post(
        "/api/reports",
        headers=analyst,
        json={"type": "attacks", "range": "24h"},
    )
    assert admin_report.status_code == 201
    assert analyst_report.status_code == 201
    assert "totalRequestsInspected" in admin_report.get_json()["report"]["snapshot"]
    assert client.get("/api/reports", headers=analyst).get_json()["total"] == 1
    assert client.get("/api/reports", headers=admin).get_json()["total"] == 2

    analyst_cannot_delete_admin_report = client.delete(
        f"/api/reports/{admin_report.get_json()['report']['id']}",
        headers=analyst,
    )
    assert analyst_cannot_delete_admin_report.status_code == 403
    assert client.delete(
        f"/api/reports/{admin_report.get_json()['report']['id']}",
        headers=admin,
    ).status_code == 200
    assert client.get("/api/reports", headers=admin).get_json()["total"] == 1
    audit_actions = {
        entry["action"]
        for entry in client.get("/api/admin/audit-logs?limit=100", headers=admin).get_json()["audit_logs"]
    }
    assert {"report.generated", "report.deleted"} <= audit_actions


def test_missing_user_roles_default_to_analyst_without_overwriting_existing_roles():
    mongo_client = mongomock.MongoClient()
    db = mongo_client["aegis_role_migration_test"]
    missing_role = db.users.insert_one({"name": "Legacy Analyst", "email": "legacy@example.com"})
    existing_role = db.users.insert_one(
        {"name": "Existing Admin", "email": "admin-existing@example.com", "role": "admin"}
    )
    create_app(
        {
            "TESTING": True,
            "SECRET_KEY": "role-migration-secret-with-sufficient-entropy",
            "JWT_SECRET_KEY": "role-migration-jwt-with-sufficient-entropy",
            "MONGO_CLIENT": mongo_client,
            "MONGO_DB_NAME": "aegis_role_migration_test",
            "SECURITY_EVENT_RETENTION_DAYS": 180,
        }
    )
    assert db.users.find_one({"_id": missing_role.inserted_id})["role"] == "analyst"
    assert db.users.find_one({"_id": existing_role.inserted_id})["role"] == "admin"
