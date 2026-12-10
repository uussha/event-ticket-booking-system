import jwt
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pwdlib import PasswordHash
from sqlalchemy import URL, create_engine, text


def test_fastapi_test_client():
    with TestClient(FastAPI()) as client:
        response = client.get("/openapi.json")

    assert response.status_code == 200
    assert response.json()["info"]["title"] == "FastAPI"


def test_sqlalchemy_can_open_a_sqlite_file(tmp_path):
    database_path = tmp_path / "setup.sqlite3"
    database_url = URL.create("sqlite", database=str(database_path))
    engine = create_engine(database_url)
    try:
        with engine.connect() as connection:
            assert connection.scalar(text("SELECT 1")) == 1
    finally:
        engine.dispose()

    assert database_path.is_file()


def test_jwt_can_round_trip():
    test_key = "local-smoke-test-key-only-not-for-app-use"
    token = jwt.encode({"sub": "setup-test"}, test_key, algorithm="HS256")

    assert jwt.decode(token, test_key, algorithms=["HS256"]) == {"sub": "setup-test"}


def test_argon2_can_hash_and_verify_a_password():
    password_hash = PasswordHash.recommended()
    encoded = password_hash.hash("setup-test-password")

    assert encoded.startswith("$argon2id$")
    assert password_hash.verify("setup-test-password", encoded)
