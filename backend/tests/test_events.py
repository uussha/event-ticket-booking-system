from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta, timezone
from threading import Barrier

import jwt
import pytest
from fastapi.testclient import TestClient
from pwdlib import PasswordHash
from sqlalchemy import MetaData, URL, create_engine, inspect, select
from sqlalchemy.exc import IntegrityError

from backend.app.db import open_database
from backend.app.main import create_app
from backend.app.models import Event, User
from backend.app.security import create_access_token


JWT_SECRET = "signing-key-for-event-tests-only-123"
ADMIN_ROUTES = [
    ("POST", "/api/events"),
    ("PUT", "/api/events/1"),
    ("DELETE", "/api/events/1"),
    ("POST", "/api/events/1/add-seats"),
]


@pytest.fixture
def database_path(tmp_path, monkeypatch):
    path = tmp_path / "events.sqlite3"
    monkeypatch.setenv("BOOKING_DATABASE_PATH", str(path))
    return path


@pytest.fixture
def session_factory(database_path):
    with open_database() as factory:
        yield factory


@pytest.fixture
def client(session_factory):
    with TestClient(create_app(session_factory=session_factory, jwt_secret=JWT_SECRET)) as client:
        yield client


@pytest.fixture(scope="module")
def account_password_hash():
    return PasswordHash.recommended().hash("password-for-event-test-accounts")


@pytest.fixture
def headers(session_factory, account_password_hash):
    with session_factory.begin() as session:
        admin = User(email="admin@example.com", password_hash=account_password_hash, is_admin=True)
        customer = User(email="customer@example.com", password_hash=account_password_hash, is_admin=False)
        session.add_all([admin, customer])
        session.flush()
        admin_id, customer_id = admin.id, customer.id

    expired = jwt.encode(
        {"sub": str(customer_id), "exp": datetime.now(UTC) - timedelta(minutes=5)},
        JWT_SECRET,
        algorithm="HS256",
    )
    return {
        "admin": {"Authorization": f"Bearer {create_access_token(admin_id, JWT_SECRET)}"},
        "customer": {"Authorization": f"Bearer {create_access_token(customer_id, JWT_SECRET)}"},
        "missing": {},
        "invalid": {"Authorization": "Bearer invalid-token"},
        "expired": {"Authorization": f"Bearer {expired}"},
    }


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


@pytest.fixture
def search_events(seed_event, future_start):
    start = future_start.replace(tzinfo=None)
    seed_event()
    seed_event(
        event_code="ANNEX-JAZZ",
        name="Jazz Workshop",
        venue="Museum Annex",
        category="conference",
        starts_at=start + timedelta(days=1),
        ticket_price_cents=1998,
    )
    seed_event(
        event_code="ORCHESTRA",
        name="Orchestra Night",
        starts_at=start + timedelta(days=2),
        ticket_price_cents=2000,
    )
    seed_event(
        event_code="CITY-RUN",
        name="City Run",
        venue="City Park",
        category="sports",
        starts_at=start + timedelta(days=3),
        ticket_price_cents=4000,
    )


def assert_event_details(event, expected):
    for field in ("event_code", "name", "venue", "category", "ticket_price", "seats_available"):
        assert event[field] == expected[field], field
    start = datetime.fromisoformat(event["starts_at"])
    assert start.utcoffset() == timedelta(0)
    assert start == datetime.fromisoformat(expected["starts_at"])


def test_admin_creates_an_event_with_all_required_fields(client, headers, event_data, future_start):
    offset = timezone(timedelta(hours=5, minutes=30))
    details = {**event_data, "starts_at": future_start.astimezone(offset).isoformat()}

    response = client.post("/api/events", json=details, headers=headers["admin"])

    assert response.status_code == 201, response.text
    event = response.json()
    assert type(event["id"]) is int and event["id"] > 0
    assert_event_details(event, details)


def test_events_receive_distinct_ids_and_codes(client, headers, event_data):
    first = client.post("/api/events", json=event_data, headers=headers["admin"])
    assert first.status_code == 201, first.text

    other_event = {**event_data, "event_code": "CITY-RUN"}
    second = client.post("/api/events", json=other_event, headers=headers["admin"])

    assert second.status_code == 201, second.text
    assert first.json()["id"] != second.json()["id"]
    assert {first.json()["event_code"], second.json()["event_code"]} == {"RIVER-JAZZ", "CITY-RUN"}


def test_create_rejects_a_duplicate_code(client, headers, event_data, seed_event, session_factory):
    existing_id = seed_event()
    duplicate = {**event_data, "name": "Another Show"}

    response = client.post("/api/events", json=duplicate, headers=headers["admin"])

    assert response.status_code == 409, response.text
    assert "code" in response.json()["detail"].lower()
    with session_factory() as session:
        event = session.scalars(select(Event)).one()
        assert (event.id, event.name) == (existing_id, event_data["name"])


def test_update_rejects_another_events_code(client, headers, event_data, seed_event, session_factory):
    seed_event()
    event_id = seed_event(event_code="OTHER-SHOW", name="Other Show")

    response = client.put(f"/api/events/{event_id}", json=event_data, headers=headers["admin"])

    assert response.status_code == 409, response.text
    assert "code" in response.json()["detail"].lower()
    with session_factory() as session:
        event = session.get(Event, event_id)
        assert (event.event_code, event.name) == ("OTHER-SHOW", "Other Show")


@pytest.mark.parametrize(
    "field", ["event_code", "name", "venue", "category", "starts_at", "ticket_price", "seats_available"]
)
def test_create_requires_every_event_field(client, headers, event_data, session_factory, field):
    del event_data[field]

    response = client.post("/api/events", json=event_data, headers=headers["admin"])

    assert response.status_code == 422, response.text
    with session_factory() as session:
        assert session.scalar(select(Event.id)) is None


@pytest.mark.parametrize(
    ("field", "value"),
    [
        pytest.param("event_code", " ", id="blank-code"),
        pytest.param("name", " ", id="blank-name"),
        pytest.param("venue", " ", id="blank-venue"),
        pytest.param("category", " ", id="blank-category"),
        pytest.param("starts_at", "not-a-date", id="invalid-date"),
        pytest.param("starts_at", "2099-06-01T18:00:00", id="missing-time-zone"),
        pytest.param("starts_at", "0001-01-01T00:00:00+01:00", id="before-utc-range"),
        pytest.param("starts_at", "9999-12-31T23:59:59-01:00", id="after-utc-range"),
        pytest.param("ticket_price", "-0.01", id="negative-price"),
        pytest.param("ticket_price", "19.999", id="fractional-cent"),
        pytest.param("seats_available", -1, id="negative-seats"),
        pytest.param("seats_available", 1.5, id="fractional-seats"),
        pytest.param("seats_available", True, id="boolean-seats"),
    ],
)
def test_create_rejects_invalid_event_details(client, headers, event_data, session_factory, field, value):
    response = client.post("/api/events", json={**event_data, field: value}, headers=headers["admin"])

    assert response.status_code == 422, response.text
    with session_factory() as session:
        assert session.scalar(select(Event.id)) is None


@pytest.mark.parametrize(
    "invalid_fields",
    [{"name": " "}, {"ticket_price": "-0.01"}, {"seats_available": 1.5}],
    ids=["blank-name", "negative-price", "fractional-seats"],
)
def test_update_rejects_invalid_details_without_writing_changes(
    client, headers, event_data, seed_event, session_factory, invalid_fields
):
    event_id = seed_event()
    details = {**event_data, "venue": "A Different Hall", **invalid_fields}

    response = client.put(f"/api/events/{event_id}", json=details, headers=headers["admin"])

    assert response.status_code == 422, response.text
    with session_factory() as session:
        event = session.get(Event, event_id)
        assert event.venue == event_data["venue"]
        assert (event.name, event.ticket_price_cents, event.seats_available) == ("Sunset Jazz", 1999, 40)


def test_list_returns_all_upcoming_events_including_sold_out_events(client, headers, seed_event, future_start):
    upcoming_id = seed_event()
    sold_out_id = seed_event(event_code="SOLD-OUT", seats_available=0)
    started_at = future_start.replace(tzinfo=None) - timedelta(days=7, hours=1)
    seed_event(event_code="ALREADY-STARTED", starts_at=started_at)

    response = client.get("/api/events", headers=headers["customer"])

    assert response.status_code == 200, response.text
    events = [(event["id"], event["seats_available"]) for event in response.json()]
    assert sorted(events) == sorted([(upcoming_id, 40), (sold_out_id, 0)])


@pytest.mark.parametrize(
    ("params", "codes"),
    [
        pytest.param({"name": "jazz"}, {"RIVER-JAZZ", "ANNEX-JAZZ"}, id="name"),
        pytest.param({"venue": "river"}, {"RIVER-JAZZ", "ORCHESTRA"}, id="venue"),
        pytest.param({"category": "concert"}, {"RIVER-JAZZ", "ORCHESTRA"}, id="category"),
        pytest.param({"min_price": "19.99", "max_price": "20.00"}, {"RIVER-JAZZ", "ORCHESTRA"}, id="price-range"),
    ],
)
def test_search_by_field(client, headers, search_events, params, codes):
    response = client.get("/api/events/search", params=params, headers=headers["customer"])

    assert response.status_code == 200, response.text
    assert sorted(event["event_code"] for event in response.json()) == sorted(codes)


def test_search_by_date_range_includes_both_boundaries(client, headers, search_events, future_start):
    params = {
        "date_from": (future_start + timedelta(days=1)).isoformat(),
        "date_to": (future_start + timedelta(days=2)).isoformat(),
    }

    response = client.get("/api/events/search", params=params, headers=headers["customer"])

    assert response.status_code == 200, response.text
    assert sorted(event["event_code"] for event in response.json()) == ["ANNEX-JAZZ", "ORCHESTRA"]


def test_search_combines_filters(client, headers, search_events, future_start):
    params = {
        "name": "jazz",
        "venue": "river",
        "category": "concert",
        "date_from": future_start.isoformat(),
        "date_to": (future_start + timedelta(days=1)).isoformat(),
        "min_price": "19.99",
        "max_price": "19.99",
    }

    response = client.get("/api/events/search", params=params, headers=headers["customer"])

    assert response.status_code == 200, response.text
    assert [event["event_code"] for event in response.json()] == ["RIVER-JAZZ"]


def test_search_returns_an_empty_list_when_no_event_matches(client, headers, search_events):
    response = client.get("/api/events/search", params={"name": "no such event"}, headers=headers["customer"])

    assert response.status_code == 200, response.text
    assert response.json() == []


@pytest.mark.parametrize("code", ["RIVER-JAZZ", "EVENING-JAZZ"], ids=["same-code", "new-code"])
def test_admin_updates_event_details_and_keeps_its_id(
    client, headers, seed_event, session_factory, future_start, code
):
    event_id = seed_event()
    later_start = future_start + timedelta(days=1)
    details = {
        "event_code": code,
        "name": "Evening Jazz",
        "venue": "Main Hall",
        "category": "conference",
        "starts_at": later_start.isoformat(),
        "ticket_price": "20.01",
        "seats_available": 45,
    }

    response = client.put(f"/api/events/{event_id}", json=details, headers=headers["admin"])

    assert response.status_code == 200, response.text
    assert response.json()["id"] == event_id
    assert_event_details(response.json(), details)
    with session_factory() as session:
        event = session.get(Event, event_id)
        assert (event.event_code, event.name, event.venue, event.category) == (
            code, "Evening Jazz", "Main Hall", "conference"
        )
        assert event.starts_at == later_start.replace(tzinfo=None)
        assert (event.ticket_price_cents, event.seats_available) == (2001, 45)


def test_admin_deletes_an_event(client, headers, seed_event, session_factory):
    event_id = seed_event()

    response = client.delete(f"/api/events/{event_id}", headers=headers["admin"])

    assert response.status_code == 204, response.text
    assert response.content == b""
    with session_factory() as session:
        assert session.get(Event, event_id) is None


@pytest.mark.parametrize("operation", ["update", "delete", "add-seats"])
def test_admin_operations_return_not_found_for_an_unknown_event(client, headers, event_data, operation):
    path = "/api/events/999999"
    admin = headers["admin"]
    if operation == "update":
        response = client.put(path, json=event_data, headers=admin)
    elif operation == "delete":
        response = client.delete(path, headers=admin)
    else:
        response = client.post(f"{path}/add-seats", json={"seats": 50}, headers=admin)

    assert response.status_code == 404, response.text


@pytest.mark.parametrize("available_seats", [0, 12], ids=["sold-out", "seats-available"])
def test_admin_adds_seats_using_the_required_body(client, headers, seed_event, session_factory, available_seats):
    event_id = seed_event(seats_available=available_seats)

    response = client.post(f"/api/events/{event_id}/add-seats", json={"seats": 50}, headers=headers["admin"])

    assert response.status_code == 200, response.text
    assert response.json()["id"] == event_id
    assert response.json()["seats_available"] == available_seats + 50
    with session_factory() as session:
        assert session.get(Event, event_id).seats_available == available_seats + 50


@pytest.mark.parametrize(
    "body", [{"seats": 0}, {"seats": -2}, {"seats": 1.5}, {"seats": True}, {}],
    ids=["zero", "negative", "fractional", "boolean", "missing"],
)
def test_add_seats_rejects_invalid_amounts_without_changing_availability(
    client, headers, seed_event, session_factory, body
):
    event_id = seed_event(seats_available=12)

    response = client.post(f"/api/events/{event_id}/add-seats", json=body, headers=headers["admin"])

    assert response.status_code == 422, response.text
    with session_factory() as session:
        assert session.get(Event, event_id).seats_available == 12


@pytest.mark.parametrize("auth", ["missing", "invalid", "expired"])
@pytest.mark.parametrize(
    ("method", "path"), [("GET", "/api/events"), ("GET", "/api/events/search"), *ADMIN_ROUTES]
)
def test_every_event_endpoint_requires_a_valid_token(client, headers, method, path, auth):
    response = client.request(method, path, headers=headers[auth])

    assert response.status_code == 401, response.text
    assert response.headers["WWW-Authenticate"] == "Bearer"


@pytest.mark.parametrize(("method", "path"), ADMIN_ROUTES)
def test_normal_users_cannot_use_admin_event_endpoints(client, headers, method, path):
    response = client.request(method, path, headers=headers["customer"])

    assert response.status_code == 403, response.text


def test_created_event_survives_reopening_the_sqlite_database(database_path, session_factory, headers, event_data):
    with TestClient(create_app(jwt_secret=JWT_SECRET)) as first_client:
        response = first_client.post("/api/events", json=event_data, headers=headers["admin"])
        assert response.status_code == 201, response.text
        event_id = response.json()["id"]

    assert database_path.is_file()
    with session_factory() as session:
        event = session.get(Event, event_id)
        assert event.ticket_price_cents == 1999
        assert event.starts_at == datetime.fromisoformat(event_data["starts_at"]).replace(tzinfo=None)

    with TestClient(create_app(jwt_secret=JWT_SECRET)) as second_client:
        response = second_client.get("/api/events", headers=headers["customer"])

    assert response.status_code == 200, response.text
    (event,) = response.json()
    assert event["id"] == event_id
    assert_event_details(event, event_data)


def test_sqlite_rejects_duplicate_codes_without_the_api(seed_event):
    seed_event()

    with pytest.raises(IntegrityError):
        seed_event()


def test_existing_events_table_gains_a_unique_code_index(database_path, future_start):
    legacy_table = Event.__table__.to_metadata(MetaData())
    legacy_table.indexes.clear()
    engine = create_engine(URL.create("sqlite", database=str(database_path)))
    try:
        with engine.begin() as connection:
            legacy_table.create(connection)
            connection.execute(
                legacy_table.insert().values(
                    event_code="EXISTING",
                    name="Existing Event",
                    venue="Main Hall",
                    category="concert",
                    starts_at=future_start.replace(tzinfo=None),
                    ticket_price_cents=500,
                    seats_available=30,
                )
            )

        with open_database() as factory, factory() as session:
            assert session.scalar(select(Event.event_code)) == "EXISTING"

        assert any(
            index["unique"] and index["column_names"] == ["event_code"]
            for index in inspect(engine).get_indexes("events")
        )
    finally:
        engine.dispose()


def test_concurrent_seat_additions_all_persist(client, headers, session_factory, seed_event):
    event_id = seed_event(seats_available=12)
    amounts = [1, 2, 3, 4, 5, 6, 7, 8]
    start = Barrier(len(amounts))

    def add_seats(amount):
        start.wait(timeout=10)
        return client.post(f"/api/events/{event_id}/add-seats", json={"seats": amount}, headers=headers["admin"])

    with ThreadPoolExecutor(max_workers=len(amounts)) as pool:
        responses = list(pool.map(add_seats, amounts))

    for response in responses:
        assert response.status_code == 200, response.text
    with session_factory() as session:
        assert session.get(Event, event_id).seats_available == 12 + sum(amounts)


def test_seat_addition_rejects_overflow_without_changing_availability(client, headers, session_factory, seed_event):
    max_seats = 2**63 - 1
    event_id = seed_event(seats_available=max_seats)

    response = client.post(f"/api/events/{event_id}/add-seats", json={"seats": 1}, headers=headers["admin"])

    assert response.status_code == 422, response.text
    with session_factory() as session:
        assert session.get(Event, event_id).seats_available == max_seats


@pytest.mark.parametrize("bounds", ["dates", "prices"])
def test_search_rejects_inverted_ranges(client, headers, future_start, bounds):
    ranges = {
        "dates": {"date_from": (future_start + timedelta(days=1)).isoformat(), "date_to": future_start.isoformat()},
        "prices": {"min_price": "20.00", "max_price": "19.99"},
    }

    response = client.get("/api/events/search", params=ranges[bounds], headers=headers["customer"])

    assert response.status_code == 422, response.text


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("date_from", "0001-01-01T00:00:00+01:00"),
        ("date_to", "9999-12-31T23:59:59-01:00"),
    ],
)
def test_search_rejects_timestamps_outside_the_utc_range(client, headers, field, value):
    response = client.get("/api/events/search", params={field: value}, headers=headers["customer"])

    assert response.status_code == 422, response.text


@pytest.mark.parametrize(
    ("path", "method", "expected_statuses"),
    [
        ("/api/events", "get", {"200", "401"}),
        ("/api/events/search", "get", {"200", "401", "422"}),
        ("/api/events", "post", {"201", "401", "403", "409", "422"}),
        ("/api/events/{event_id}", "put", {"200", "401", "403", "404", "409", "422"}),
        ("/api/events/{event_id}", "delete", {"204", "401", "403", "404", "422"}),
        ("/api/events/{event_id}/add-seats", "post", {"200", "401", "403", "404", "422"}),
    ],
)
def test_openapi_documents_event_success_and_error_responses(client, path, method, expected_statuses):
    schema = client.get("/openapi.json").json()

    responses = schema["paths"][path][method]["responses"]
    assert expected_statuses <= responses.keys()
    assert "501" not in responses
