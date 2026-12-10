import getpass
import warnings
from datetime import UTC, datetime, timedelta

import jwt
import pytest
from fastapi.testclient import TestClient
from pwdlib import PasswordHash
from sqlalchemy import URL, create_engine, select
from sqlalchemy.orm import Session

from backend.app.main import create_app
from backend.app.models import User


EMAIL = "owner@example.com"
PASSWORD = "a-long-password-for-test-accounts"
JWT_SECRET = "signing-key-for-config-tests-only-123"


@pytest.fixture
def database_path(tmp_path, monkeypatch):
    path = tmp_path / "booking.sqlite3"
    monkeypatch.setenv("BOOKING_DATABASE_PATH", str(path))
    monkeypatch.setenv("BOOKING_JWT_SECRET", JWT_SECRET)
    return path


def run_create_admin(monkeypatch, password, confirmation):
    from backend.app.create_admin import main

    answers = iter([password, confirmation])
    monkeypatch.setattr("builtins.input", lambda prompt: EMAIL)
    monkeypatch.setattr(getpass, "getpass", lambda prompt: next(answers))
    return main()


def test_app_reopens_its_configured_database(database_path):
    with TestClient(create_app()) as client:
        response = client.post("/api/auth/register", json={"email": EMAIL, "password": PASSWORD})
        assert response.status_code == 201, response.text
        user_id = response.json()["id"]

    assert database_path.is_file()
    with TestClient(create_app()) as client:
        login = client.post("/api/auth/login", json={"email": EMAIL.upper(), "password": PASSWORD})
        assert login.status_code == 200, login.text
        token = login.json()["access_token"]
        claims = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        assert claims["sub"] == str(user_id)

        headers = {"Authorization": f"Bearer {token}"}
        upcoming = client.get("/api/events", headers=headers)
        assert upcoming.status_code == 200, upcoming.text
        assert upcoming.json() == []
        assert client.post("/api/events", headers=headers).status_code == 403


@pytest.mark.parametrize("secret", [None, "too-short"], ids=["missing", "too-short"])
def test_app_requires_a_configured_jwt_secret(database_path, monkeypatch, secret):
    if secret is None:
        monkeypatch.delenv("BOOKING_JWT_SECRET")
    else:
        monkeypatch.setenv("BOOKING_JWT_SECRET", secret)

    with pytest.raises(RuntimeError, match="BOOKING_JWT_SECRET"):
        create_app()
    assert not database_path.exists()


@pytest.mark.parametrize(
    ("method", "path", "status_code"),
    [
        ("post", "/api/auth/register", "409"),
        ("post", "/api/auth/login", "401"),
        ("get", "/api/events", "401"),
        ("post", "/api/events", "401"),
        ("post", "/api/events", "403"),
    ],
)
def test_openapi_documents_auth_errors(database_path, method, path, status_code):
    with TestClient(create_app()) as client:
        schema = client.get("/openapi.json").json()

    responses = schema["paths"][path][method]["responses"]
    assert status_code in responses
    response = responses[status_code]
    assert response["description"]
    response_schema = response["content"]["application/json"]["schema"]
    name = response_schema["$ref"].rsplit("/", 1)[-1]
    assert schema["components"]["schemas"][name]["properties"]["detail"]["type"] == "string"
    if status_code == "401":
        assert "WWW-Authenticate" in response["headers"]


@pytest.mark.parametrize(
    ("password", "extra_fields"),
    [("too-short", {}), (PASSWORD, {"is_admin": True})],
    ids=["short-password", "admin-field"],
)
def test_registration_validation_does_not_echo_password(database_path, password, extra_fields):
    with TestClient(create_app()) as client:
        response = client.post(
            "/api/auth/register", json={"email": EMAIL, "password": password, **extra_fields}
        )

    assert response.status_code == 422, response.text
    assert password not in response.text


def test_admin_command_creates_one_admin_and_refuses_duplicates(database_path, monkeypatch, capsys):
    monkeypatch.delenv("BOOKING_JWT_SECRET")
    assert run_create_admin(monkeypatch, PASSWORD, PASSWORD) == 0
    assert run_create_admin(monkeypatch, "replacement-password-for-test", "replacement-password-for-test") == 1
    output = capsys.readouterr()
    assert "already exists" in output.err
    assert PASSWORD not in output.out + output.err

    engine = create_engine(URL.create("sqlite", database=str(database_path)))
    try:
        with Session(engine) as session:
            user = session.scalars(select(User)).one()
            assert user.email == EMAIL
            assert user.is_admin is True
            assert user.password_hash != PASSWORD
            assert PasswordHash.recommended().verify(PASSWORD, user.password_hash)
    finally:
        engine.dispose()

    monkeypatch.setenv("BOOKING_JWT_SECRET", JWT_SECRET)
    with TestClient(create_app()) as client:
        login = client.post("/api/auth/login", json={"email": EMAIL, "password": PASSWORD})
        assert login.status_code == 200, login.text
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
        event = {
            "event_code": "ADMIN-TEST",
            "name": "Admin Test Concert",
            "venue": "Main Hall",
            "category": "concert",
            "starts_at": (datetime.now(UTC) + timedelta(days=7)).isoformat(),
            "ticket_price": "20.00",
            "seats_available": 40,
        }
        created = client.post("/api/events", json=event, headers=headers)
        assert created.status_code == 201, created.text
        assert created.json()["event_code"] == event["event_code"]


def test_admin_command_requires_matching_passwords(database_path, monkeypatch, capsys):
    assert run_create_admin(monkeypatch, PASSWORD, "different-password-for-test") == 1

    assert "do not match" in capsys.readouterr().err
    assert not database_path.exists()


def test_admin_command_requires_hidden_password_input(database_path, monkeypatch, capsys):
    from backend.app.create_admin import main

    def unhidden_input(prompt):
        warnings.warn("Cannot disable echo", getpass.GetPassWarning)
        pytest.fail("The command tried to read a password with echo enabled")

    monkeypatch.setattr("builtins.input", lambda prompt: EMAIL)
    monkeypatch.setattr(getpass, "getpass", unhidden_input)

    assert main() == 1
    assert "hidden password input" in capsys.readouterr().err
    assert not database_path.exists()
