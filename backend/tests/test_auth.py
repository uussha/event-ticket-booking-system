from datetime import UTC, datetime, timedelta

import jwt
import pytest
from fastapi.testclient import TestClient
from pwdlib import PasswordHash
from sqlalchemy import URL, create_engine, select
from sqlalchemy.orm import sessionmaker

from backend.app.main import create_app
from backend.app.models import Base, User


EMAIL = "ada@example.com"
PASSWORD = "a-test-password-for-ada"
CREDENTIALS = {"email": EMAIL, "password": PASSWORD}
JWT_SECRET = "signing-key-for-auth-tests-only-123"
OTHER_JWT_SECRET = "different-signing-key-for-tests-456"


@pytest.fixture
def session_factory(tmp_path):
    database_url = URL.create("sqlite", database=str(tmp_path / "auth.sqlite3"))
    engine = create_engine(database_url)
    try:
        Base.metadata.create_all(engine)
        yield sessionmaker(engine)
    finally:
        engine.dispose()


@pytest.fixture
def client(session_factory):
    app = create_app(session_factory=session_factory, jwt_secret=JWT_SECRET)
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def existing_user_id(session_factory):
    with session_factory.begin() as session:
        user = User(
            email=EMAIL,
            password_hash=PasswordHash.recommended().hash(PASSWORD),
            is_admin=False,
        )
        session.add(user)
        session.flush()
        return user.id


def bearer_headers(user_id, *, secret=JWT_SECRET, expires_in_minutes=5):
    claims = {
        "sub": str(user_id),
        "exp": datetime.now(UTC) + timedelta(minutes=expires_in_minutes),
    }
    token = jwt.encode(claims, secret, algorithm="HS256")
    return {"Authorization": f"Bearer {token}"}


def test_register_creates_a_normal_user(client, session_factory):
    response = client.post("/api/auth/register", json=CREDENTIALS)

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["email"] == EMAIL
    with session_factory() as session:
        user = session.get(User, body["id"])
        assert user is not None
        assert user.email == EMAIL
        assert user.is_admin is False


def test_register_rejects_duplicate_email(client, session_factory, existing_user_id):
    response = client.post("/api/auth/register", json=CREDENTIALS)

    assert response.status_code == 409, response.text
    assert "email" in response.json()["detail"].lower()
    with session_factory() as session:
        user_ids = session.scalars(select(User.id).where(User.email == EMAIL)).all()
    assert user_ids == [existing_user_id]


@pytest.mark.parametrize(
    "details",
    [
        {"email": "not-an-email", "password": PASSWORD},
        {"password": PASSWORD},
        {"email": EMAIL},
        {"email": EMAIL, "password": ""},
    ],
    ids=["invalid-email", "missing-email", "missing-password", "empty-password"],
)
def test_register_rejects_invalid_details(client, session_factory, details):
    response = client.post("/api/auth/register", json=details)

    assert response.status_code == 422, response.text
    with session_factory() as session:
        assert session.scalar(select(User.id)) is None


def test_register_hashes_password_and_keeps_it_out_of_the_response(client, session_factory):
    response = client.post("/api/auth/register", json=CREDENTIALS)

    assert response.status_code == 201, response.text
    with session_factory() as session:
        user = session.scalars(select(User).where(User.email == EMAIL)).one()
        assert user.password_hash != PASSWORD
        assert PasswordHash.recommended().verify(PASSWORD, user.password_hash)
        assert user.password_hash not in response.text
    assert PASSWORD not in response.text
    assert "password" not in response.json()
    assert "password_hash" not in response.json()


def test_login_returns_a_valid_jwt(client, session_factory, existing_user_id):
    response = client.post("/api/auth/login", json=CREDENTIALS)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["token_type"].lower() == "bearer"
    claims = jwt.decode(
        body["access_token"],
        JWT_SECRET,
        algorithms=["HS256"],
        options={"require": ["sub", "exp"]},
    )
    assert claims["sub"] == str(existing_user_id)
    with session_factory() as session:
        password_hash = session.get(User, existing_user_id).password_hash
    for payload in (body, claims):
        assert "password" not in payload
        assert "password_hash" not in payload
        assert PASSWORD not in str(payload)
        assert password_hash not in str(payload)


@pytest.mark.parametrize("is_admin", [False, True], ids=["customer", "admin"])
def test_login_returns_the_authenticated_users_public_details(client, session_factory, is_admin):
    with session_factory.begin() as session:
        user = User(email=EMAIL, password_hash=PasswordHash.recommended().hash(PASSWORD), is_admin=is_admin)
        session.add(user)
        session.flush()
        user_id = user.id

    response = client.post("/api/auth/login", json=CREDENTIALS)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["user"] == {"id": user_id, "email": EMAIL, "is_admin": is_admin}
    assert body["token_type"] == "bearer"
    claims = jwt.decode(body["access_token"], JWT_SECRET, algorithms=["HS256"])
    assert claims["sub"] == str(user_id)


@pytest.mark.parametrize(
    "credentials",
    [{**CREDENTIALS, "password": "wrong-password"}, {**CREDENTIALS, "email": "other@example.com"}],
    ids=["wrong-password", "unknown-email"],
)
def test_login_rejects_incorrect_credentials(client, existing_user_id, credentials):
    response = client.post("/api/auth/login", json=credentials)

    assert response.status_code == 401, response.text
    assert "access_token" not in response.json()


@pytest.mark.parametrize("method", ["GET", "POST"])
def test_events_require_a_token(client, method):
    response = client.request(method, "/api/events")

    assert response.status_code == 401, response.text


@pytest.mark.parametrize(
    ("secret", "expires_in_minutes"),
    [(OTHER_JWT_SECRET, 5), (JWT_SECRET, -5)],
    ids=["invalid-signature", "expired"],
)
def test_events_reject_invalid_tokens(client, existing_user_id, secret, expires_in_minutes):
    headers = bearer_headers(existing_user_id, secret=secret, expires_in_minutes=expires_in_minutes)

    response = client.get("/api/events", headers=headers)

    assert response.status_code == 401, response.text


def test_normal_user_cannot_create_an_event(client, existing_user_id):
    response = client.post("/api/events", json={}, headers=bearer_headers(existing_user_id))

    assert response.status_code == 403, response.text


@pytest.mark.parametrize(
    "admin_fields", [{"is_admin": True}, {"role": "admin"}], ids=["is-admin", "role"]
)
def test_register_rejects_admin_fields(client, session_factory, admin_fields):
    response = client.post("/api/auth/register", json={**CREDENTIALS, **admin_fields})

    assert response.status_code == 422, response.text
    with session_factory() as session:
        assert session.scalar(select(User.id)) is None
