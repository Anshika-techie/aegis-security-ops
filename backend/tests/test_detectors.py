import mongomock
import pytest

from backend.app import create_app
from backend.security import command_injection, path_traversal, sql_injection, xss_detector


@pytest.fixture
def client():
    mongo_client = mongomock.MongoClient()
    app = create_app(
        {
            "TESTING": True,
            "SECRET_KEY": "detector-test-secret-with-sufficient-entropy",
            "JWT_SECRET_KEY": "detector-test-jwt-secret-with-sufficient-entropy",
            "MONGO_CLIENT": mongo_client,
            "MONGO_DB_NAME": "aegis_detector_test",
            "SECURITY_EVENT_RETENTION_DAYS": 180,
        }
    )
    return app.test_client(), app


@pytest.mark.parametrize(
    "payload",
    ["' OR 1=1 --", "UNION SELECT email FROM users", "DROP TABLE users;"],
)
def test_sql_injection_detector(payload):
    assert sql_injection.detect(payload)


def test_sql_detector_allows_ordinary_text():
    assert sql_injection.detect("search for account status") is None


@pytest.mark.parametrize(
    "payload",
    [
        "<script>alert(1)</script>",
        "<img src=x onerror=alert(1)>",
        "javascript:alert(1)",
        "%253Cscript%253Ealert(1)%253C%252Fscript%253E",
    ],
)
def test_xss_detector(payload):
    assert xss_detector.detect(payload)


def test_xss_detector_allows_plain_text():
    assert xss_detector.detect("Aegis security operations dashboard") is None


@pytest.mark.parametrize(
    "payload",
    [
        "../etc/passwd",
        r"..\windows\win.ini",
        "%2e%2e%2fetc%2fpasswd",
        "%252e%252e%252fetc%252fpasswd",
        "/var/www/.env",
    ],
)
def test_path_traversal_detector(payload):
    assert path_traversal.detect(payload)


def test_path_traversal_detector_allows_normal_paths():
    assert path_traversal.detect("/reports/2025/summary.pdf") is None


@pytest.mark.parametrize(
    "payload",
    ["; whoami", "file.txt%3B%20cat%20/etc/passwd", "$(curl example.invalid)", "`id`"],
)
def test_command_injection_detector(payload):
    assert command_injection.detect(payload)


def test_command_injection_detector_allows_normal_text():
    assert command_injection.detect("Run the security command center dashboard") is None


@pytest.mark.parametrize(
    ("query", "attack_type"),
    [
        ("q=%27%20OR%201%3D1%20--", "sql_injection"),
        ("q=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E", "xss"),
        ("file=%252e%252e%252fetc%252fpasswd", "path_traversal"),
    ],
)
def test_middleware_blocks_and_logs_detected_requests(client, query, attack_type):
    test_client, app = client
    response = test_client.get(f"/api/security/events?{query}")
    assert response.status_code == 403
    events = list(app.extensions["mongo_db"].security_events.find({}))
    assert any(event["attack_type"] == attack_type for event in events)
    assert all("password" not in event and "token" not in event for event in events)
    assert all(event["endpoint"] == "/api/security/events" for event in events)


def test_middleware_allows_legitimate_json_input(client):
    test_client, app = client
    response = test_client.post(
        "/api/auth/register",
        json={
            "name": "Sam Example",
            "email": "sam@example.com",
            "password": "StrongPassword4!",
        },
    )
    assert response.status_code == 201
    assert app.extensions["mongo_db"].security_events.count_documents({}) == 0


def test_command_injection_detection_obeys_persisted_rule_switch(client):
    test_client, app = client
    response = test_client.get("/api/security/events?q=%3B%20whoami")
    assert response.status_code == 403
    assert app.extensions["mongo_db"].security_events.count_documents(
        {"attack_type": "command_injection"}
    ) == 1

    app.extensions["mongo_db"].detection_rules.update_one(
        {"rule_id": "command_injection"},
        {"$set": {"enabled": False}},
    )
    allowed = test_client.get("/api/security/events?q=%3B%20whoami")
    assert allowed.status_code == 401
    assert app.extensions["mongo_db"].security_events.count_documents(
        {"attack_type": "command_injection"}
    ) == 1


def test_abnormal_request_rate_rule_threshold_blocks_and_deduplicates_event(client):
    test_client, app = client
    app.extensions["mongo_db"].detection_rules.update_one(
        {"rule_id": "abnormal_request_rate"},
        {"$set": {"enabled": True, "threshold": 2, "window_seconds": 60}},
    )
    assert test_client.get("/api/auth/me").status_code == 401
    assert test_client.get("/api/auth/me").status_code == 401
    assert test_client.get("/api/auth/me").status_code == 429
    assert test_client.get("/api/auth/me").status_code == 429
    assert app.extensions["mongo_db"].security_events.count_documents(
        {"attack_type": "abnormal_request_rate"}
    ) == 1


def test_non_json_body_is_not_scanned_as_markup(client):
    test_client, app = client
    response = test_client.post(
        "/api/auth/login",
        data="<script>alert(1)</script>",
        content_type="text/plain",
    )
    assert response.status_code == 400
    assert app.extensions["mongo_db"].security_events.count_documents({}) == 0
