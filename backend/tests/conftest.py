from datetime import UTC, datetime, timedelta

import pytest
from pwdlib import PasswordHash

from backend.app.db import open_database
from backend.app.models import Event


@pytest.fixture
def database_path(tmp_path, monkeypatch):
    path = tmp_path / "booking-test.sqlite3"
    monkeypatch.setenv("BOOKING_DATABASE_PATH", str(path))
    return path


@pytest.fixture
def session_factory(database_path):
    with open_database() as factory:
        yield factory


@pytest.fixture(scope="module")
def account_password_hash():
    return PasswordHash.recommended().hash("password-for-test-accounts")


@pytest.fixture
def future_start():
    return (datetime.now(UTC) + timedelta(days=7)).replace(microsecond=0)


@pytest.fixture
def event_data(future_start):
    return {
        "event_code": "RIVER-JAZZ",
        "name": "Sunset Jazz",
        "venue": "Riverside Hall",
        "category": "concert",
        "starts_at": future_start.isoformat(),
        "ticket_price": "19.99",
        "seats_available": 40,
    }


@pytest.fixture
def seed_event(session_factory, future_start):
    def insert(**fields):
        defaults = {
            "event_code": "RIVER-JAZZ",
            "name": "Sunset Jazz",
            "venue": "Riverside Hall",
            "category": "concert",
            "starts_at": future_start.replace(tzinfo=None),
            "ticket_price_cents": 1999,
            "seats_available": 40,
        }
        with session_factory.begin() as session:
            event = Event(**(defaults | fields))
            session.add(event)
            session.flush()
            return event.id

    return insert
