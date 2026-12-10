from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import UTC, datetime, timedelta
from sqlite3 import connect
from threading import Barrier

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event as sqlalchemy_event
from sqlalchemy import delete, select, text
from sqlalchemy.exc import IntegrityError

from backend.app.db import open_database
from backend.app.main import create_app
from backend.app.models import SQLITE_INTEGER_MAX, Booking, Event, User
from backend.app.security import create_access_token


JWT_SECRET = "signing-key-for-booking-tests-only-123"
OTHER_JWT_SECRET = "different-key-for-booking-tests-only-456"
WRITE_FAILURE = "forced booking test write failure"


@pytest.fixture
def app(session_factory):
    return create_app(session_factory=session_factory, jwt_secret=JWT_SECRET)


@pytest.fixture
def client(app):
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def users(session_factory, account_password_hash):
    with session_factory.begin() as session:
        accounts = {
            role: User(
                email=f"{role}@example.com",
                password_hash=account_password_hash,
                is_admin=role == "admin",
            )
            for role in ("owner", "other", "admin")
        }
        session.add_all(accounts.values())
        session.flush()
        return {role: account.id for role, account in accounts.items()}


@pytest.fixture
def headers(users):
    valid_headers = {
        role: {"Authorization": f"Bearer {create_access_token(user_id, JWT_SECRET)}"}
        for role, user_id in users.items()
    }
    invalid_token = create_access_token(users["owner"], OTHER_JWT_SECRET)
    expired_token = jwt.encode(
        {"sub": str(users["owner"]), "exp": datetime.now(UTC) - timedelta(minutes=5)},
        JWT_SECRET,
        algorithm="HS256",
    )
    return {
        **valid_headers,
        "missing": {},
        "invalid": {"Authorization": f"Bearer {invalid_token}"},
        "expired": {"Authorization": f"Bearer {expired_token}"},
    }


@pytest.fixture
def seed_booking(session_factory):
    def insert(event_id, user_id, *, tickets=2, total_price_cents=3998, status="confirmed"):
        with session_factory.begin() as session:
            booking = Booking(
                event_id=event_id,
                user_id=user_id,
                tickets=tickets,
                total_price_cents=total_price_cents,
                booked_at=datetime.now(UTC).replace(tzinfo=None),
                status=status,
            )
            session.add(booking)
            session.flush()
            return booking.id

    return insert


@pytest.fixture
def fail_database_write(session_factory):
    def install(trigger_target):
        failures = []
        with session_factory.begin() as session:
            engine = session.get_bind()
            # ABORT rejects this SQL statement and leaves earlier statements to the transaction.
            session.execute(text(f"""
                CREATE TRIGGER reject_booking_test_write BEFORE {trigger_target}
                BEGIN SELECT RAISE(ABORT, '{WRITE_FAILURE}'); END
            """))

        @sqlalchemy_event.listens_for(engine, "handle_error")
        def record_failure(context):
            failures.append(str(context.original_exception))

        return failures

    return install


def inventory_and_bookings(session_factory, event_id):
    with session_factory() as session:
        seats = session.get(Event, event_id).seats_available
        bookings = session.execute(select(
            Booking.id, Booking.event_id, Booking.user_id, Booking.tickets,
            Booking.total_price_cents, Booking.booked_at, Booking.status,
        ).order_by(Booking.id)).all()
        return seats, bookings


def send_together(request, actors):
    start = Barrier(len(actors))

    def send(actor):
        start.wait(timeout=10)
        return request(actor)

    with ThreadPoolExecutor(max_workers=len(actors)) as pool:
        return list(pool.map(send, actors))


def test_booking_two_tickets_persists_a_confirmed_record_and_reduces_seats(
    client, headers, users, seed_event, session_factory
):
    event_id = seed_event(seats_available=5)
    requested_at = datetime.now(UTC).replace(microsecond=0)

    response = client.post(f"/api/events/{event_id}/book", json={"tickets": 2}, headers=headers["owner"])

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["event_id"] == event_id
    assert (body["tickets"], body["total_price"], body["status"]) == (2, "39.98", "confirmed")
    booked_at = datetime.fromisoformat(body["booked_at"])
    assert booked_at.utcoffset() == timedelta(0)
    assert requested_at <= booked_at <= datetime.now(UTC)

    seats, (booking,) = inventory_and_bookings(session_factory, event_id)
    assert seats == 3
    assert (booking.id, booking.event_id, booking.user_id) == (body["id"], event_id, users["owner"])
    assert (booking.tickets, booking.total_price_cents, booking.status) == (2, 3998, "confirmed")
    assert booking.booked_at == booked_at.replace(tzinfo=None)


def test_booking_exactly_the_remaining_seats_is_allowed(client, headers, seed_event, session_factory):
    event_id = seed_event(seats_available=2)

    response = client.post(f"/api/events/{event_id}/book", json={"tickets": 2}, headers=headers["owner"])

    assert response.status_code == 201, response.text
    seats, (booking,) = inventory_and_bookings(session_factory, event_id)
    assert seats == 0
    assert booking.tickets == 2


@pytest.mark.parametrize(
    "body",
    [{"tickets": 0}, {"tickets": -1}, {"tickets": 1.5}, {"tickets": True}, {},
     {"tickets": "2"}, {"tickets": None}, {"tickets": [2]}],
    ids=["zero", "negative", "fractional", "boolean", "missing", "string", "null", "list"],
)
def test_booking_rejects_invalid_quantities_without_writing_data(client, headers, seed_event, session_factory, body):
    event_id = seed_event(seats_available=5)

    response = client.post(f"/api/events/{event_id}/book", json=body, headers=headers["owner"])

    assert response.status_code == 422, response.text
    assert inventory_and_bookings(session_factory, event_id) == (5, [])


@pytest.mark.parametrize(
    ("seats_available", "already_started", "reason"),
    [(1, False, "seat"), (0, False, "seat"), (5, True, "started")],
    ids=["over-capacity", "sold-out", "started"],
)
def test_unavailable_events_cannot_be_booked(
    client, headers, seed_event, session_factory, future_start, seats_available, already_started, reason
):
    start = datetime.now(UTC) - timedelta(hours=2) if already_started else future_start
    event_id = seed_event(seats_available=seats_available, starts_at=start.replace(tzinfo=None))

    response = client.post(f"/api/events/{event_id}/book", json={"tickets": 2}, headers=headers["owner"])

    assert response.status_code == 409, response.text
    assert reason in response.json()["detail"].lower()
    assert inventory_and_bookings(session_factory, event_id) == (seats_available, [])


def test_booking_an_unknown_event_leaves_data_unchanged(client, headers, seed_event, session_factory):
    event_id = seed_event(seats_available=5)

    response = client.post("/api/events/999999/book", json={"tickets": 2}, headers=headers["owner"])

    assert response.status_code == 404, response.text
    assert inventory_and_bookings(session_factory, event_id) == (5, [])


def test_booking_keeps_the_exact_price_after_an_admin_changes_the_event_price(
    client, headers, seed_event, event_data, session_factory
):
    event_id = seed_event(ticket_price_cents=10, seats_available=5)
    booked = client.post(f"/api/events/{event_id}/book", json={"tickets": 3}, headers=headers["owner"])
    assert booked.status_code == 201, booked.text
    assert booked.json()["total_price"] == "0.30"

    update = client.put(
        f"/api/events/{event_id}",
        json={**event_data, "ticket_price": "0.25", "seats_available": 2},
        headers=headers["admin"],
    )
    assert update.status_code == 200, update.text
    assert update.json()["ticket_price"] == "0.25"

    response = client.get("/api/bookings/me", headers=headers["owner"])

    assert response.status_code == 200, response.text
    (result,) = response.json()
    assert (result["id"], result["total_price"]) == (booked.json()["id"], "0.30")
    seats, (booking,) = inventory_and_bookings(session_factory, event_id)
    assert seats == 2
    assert booking.total_price_cents == 30


def test_my_bookings_includes_only_the_callers_confirmed_and_cancelled_bookings_with_event_details(
    client, headers, users, seed_event, seed_booking, event_data
):
    first_event = seed_event()
    second_event = seed_event(event_code="ANOTHER-SHOW", name="Another Show")
    confirmed_id = seed_booking(first_event, users["owner"])
    cancelled_id = seed_booking(second_event, users["owner"], status="cancelled")
    seed_booking(first_event, users["other"])

    response = client.get("/api/bookings/me", headers=headers["owner"])

    assert response.status_code == 200, response.text
    results = response.json()
    assert sorted((result["id"], result["status"]) for result in results) == [
        (confirmed_id, "confirmed"), (cancelled_id, "cancelled")
    ]
    by_id = {result["id"]: result for result in results}
    confirmed = by_id[confirmed_id]
    assert (confirmed["event_id"], confirmed["tickets"], confirmed["total_price"]) == (first_event, 2, "39.98")
    assert datetime.fromisoformat(confirmed["booked_at"]).utcoffset() == timedelta(0)
    event = confirmed["event"]
    assert event["id"] == first_event
    for field in ("event_code", "name", "venue", "category"):
        assert event[field] == event_data[field]
    assert datetime.fromisoformat(event["starts_at"]) == datetime.fromisoformat(event_data["starts_at"])
    assert by_id[cancelled_id]["event"]["id"] == second_event


def test_my_bookings_is_empty_for_a_user_without_bookings(client, headers, users, seed_event, seed_booking):
    seed_booking(seed_event(), users["other"])

    response = client.get("/api/bookings/me", headers=headers["owner"])

    assert response.status_code == 200, response.text
    assert response.json() == []


def test_booking_persists_after_reopening_the_sqlite_database(database_path, headers, seed_event):
    event_id = seed_event(seats_available=5)
    with TestClient(create_app(jwt_secret=JWT_SECRET)) as first_client:
        response = first_client.post(f"/api/events/{event_id}/book", json={"tickets": 2}, headers=headers["owner"])
        assert response.status_code == 201, response.text
        booking_id = response.json()["id"]

    assert database_path.is_file()
    with TestClient(create_app(jwt_secret=JWT_SECRET)) as second_client:
        response = second_client.get("/api/bookings/me", headers=headers["owner"])
        assert response.status_code == 200, response.text
        (booking,) = response.json()
        assert (booking["id"], booking["event_id"], booking["status"]) == (booking_id, event_id, "confirmed")

        events = second_client.get("/api/events", headers=headers["owner"])
        assert events.status_code == 200, events.text
        (event,) = events.json()
        assert (event["id"], event["seats_available"]) == (event_id, 3)


def test_owner_cancels_before_the_event_and_restores_seats_without_deleting_the_record(
    client, headers, users, seed_event, seed_booking, session_factory
):
    event_id = seed_event(seats_available=5)
    booking_id = seed_booking(event_id, users["owner"])
    _, (before,) = inventory_and_bookings(session_factory, event_id)

    response = client.post(f"/api/bookings/{booking_id}/cancel", headers=headers["owner"])

    assert response.status_code == 200, response.text
    result = response.json()
    assert (result["id"], result["status"]) == (booking_id, "cancelled")
    seats, (after,) = inventory_and_bookings(session_factory, event_id)
    assert seats == 7
    assert after.status == "cancelled"
    assert after[:-1] == before[:-1]


@pytest.mark.parametrize("actor", ["other", "admin"])
def test_cancellation_is_rejected_for_every_non_owner(
    client, headers, users, seed_event, seed_booking, session_factory, actor
):
    event_id = seed_event(seats_available=5)
    booking_id = seed_booking(event_id, users["owner"])
    before = inventory_and_bookings(session_factory, event_id)

    response = client.post(f"/api/bookings/{booking_id}/cancel", headers=headers[actor])

    assert response.status_code == 403, response.text
    assert inventory_and_bookings(session_factory, event_id) == before


@pytest.mark.parametrize(
    ("status", "already_started", "reason"),
    [("confirmed", True, "started"), ("cancelled", False, "cancelled")],
    ids=["event-started", "already-cancelled"],
)
def test_cancellation_conflicts_leave_booking_and_seats_unchanged(
    client, headers, users, seed_event, seed_booking, session_factory, future_start, status, already_started, reason
):
    start = datetime.now(UTC) - timedelta(hours=2) if already_started else future_start
    event_id = seed_event(seats_available=5, starts_at=start.replace(tzinfo=None))
    booking_id = seed_booking(event_id, users["owner"], status=status)
    before = inventory_and_bookings(session_factory, event_id)

    response = client.post(f"/api/bookings/{booking_id}/cancel", headers=headers["owner"])

    assert response.status_code == 409, response.text
    assert reason in response.json()["detail"].lower()
    assert inventory_and_bookings(session_factory, event_id) == before


def test_cancelling_an_unknown_booking_leaves_data_unchanged(
    client, headers, users, seed_event, seed_booking, session_factory
):
    event_id = seed_event(seats_available=5)
    seed_booking(event_id, users["owner"])
    before = inventory_and_bookings(session_factory, event_id)

    response = client.post("/api/bookings/999999/cancel", headers=headers["owner"])

    assert response.status_code == 404, response.text
    assert inventory_and_bookings(session_factory, event_id) == before


@pytest.mark.parametrize("auth", ["missing", "invalid", "expired"])
@pytest.mark.parametrize(("method", "path"), [
    ("POST", "/api/events/1/book"), ("GET", "/api/bookings/me"), ("POST", "/api/bookings/1/cancel")
])
def test_all_booking_endpoints_require_valid_authentication(client, headers, method, path, auth):
    response = client.request(method, path, headers=headers[auth])

    assert response.status_code == 401, response.text
    assert response.headers["WWW-Authenticate"] == "Bearer"


def test_simultaneous_bookings_cannot_sell_the_last_seats_twice(client, headers, seed_event, session_factory):
    event_id = seed_event(seats_available=2)

    def book(actor):
        return client.post(f"/api/events/{event_id}/book", json={"tickets": 2}, headers=headers[actor])

    responses = send_together(book, ["owner", "other"])

    assert sorted(response.status_code for response in responses) == [201, 409]
    seats, (booking,) = inventory_and_bookings(session_factory, event_id)
    assert seats == 0
    assert (booking.tickets, booking.status) == (2, "confirmed")
    successful = next(response for response in responses if response.status_code == 201)
    assert booking.id == successful.json()["id"]


def test_simultaneous_cancellations_restore_seats_only_once(
    client, headers, users, seed_event, seed_booking, session_factory
):
    event_id = seed_event(seats_available=5)
    booking_id = seed_booking(event_id, users["owner"])

    def cancel(actor):
        return client.post(f"/api/bookings/{booking_id}/cancel", headers=headers[actor])

    responses = send_together(cancel, ["owner", "owner"])

    assert sorted(response.status_code for response in responses) == [200, 409]
    seats, (booking,) = inventory_and_bookings(session_factory, event_id)
    assert seats == 7
    assert (booking.id, booking.status) == (booking_id, "cancelled")


@pytest.mark.parametrize(
    "blocked_write", ["INSERT ON bookings", "UPDATE OF seats_available ON events"],
    ids=["booking-insert", "seat-debit"],
)
def test_booking_rolls_back_both_writes_when_one_fails(
    app, headers, seed_event, session_factory, fail_database_write, blocked_write
):
    event_id = seed_event(seats_available=5)
    failures = fail_database_write(blocked_write)

    with TestClient(app, raise_server_exceptions=False) as client:
        response = client.post(f"/api/events/{event_id}/book", json={"tickets": 2}, headers=headers["owner"])

    assert response.status_code == 500, response.text
    assert WRITE_FAILURE in failures
    assert inventory_and_bookings(session_factory, event_id) == (5, [])


@pytest.mark.parametrize(
    "blocked_write", ["UPDATE OF status ON bookings", "UPDATE OF seats_available ON events"],
    ids=["booking-status", "seat-restoration"],
)
def test_cancellation_rolls_back_both_writes_when_one_fails(
    app, headers, users, seed_event, seed_booking, session_factory, fail_database_write, blocked_write
):
    event_id = seed_event(seats_available=5)
    booking_id = seed_booking(event_id, users["owner"])
    before = inventory_and_bookings(session_factory, event_id)
    failures = fail_database_write(blocked_write)

    with TestClient(app, raise_server_exceptions=False) as client:
        response = client.post(f"/api/bookings/{booking_id}/cancel", headers=headers["owner"])

    assert response.status_code == 500, response.text
    assert WRITE_FAILURE in failures
    assert inventory_and_bookings(session_factory, event_id) == before


@pytest.mark.parametrize("status", ["confirmed", "cancelled"])
def test_admin_cannot_delete_an_event_with_booking_history(
    client, headers, users, seed_event, seed_booking, session_factory, status
):
    event_id = seed_event(seats_available=5)
    seed_booking(event_id, users["owner"], status=status)
    before = inventory_and_bookings(session_factory, event_id)

    response = client.delete(f"/api/events/{event_id}", headers=headers["admin"])

    assert response.status_code == 409, response.text
    assert "book" in response.json()["detail"].lower()
    assert inventory_and_bookings(session_factory, event_id) == before


@pytest.mark.parametrize("missing_parent", ["user", "event"])
def test_sqlite_rejects_booking_with_a_missing_parent(users, seed_event, seed_booking, missing_parent):
    event_id = seed_event()
    with pytest.raises(IntegrityError, match="FOREIGN KEY constraint failed"):
        seed_booking(
            999999 if missing_parent == "event" else event_id,
            999999 if missing_parent == "user" else users["owner"],
        )


def test_sqlite_protects_event_history_even_without_the_api(users, seed_event, seed_booking, session_factory):
    event_id = seed_event()
    seed_booking(event_id, users["owner"], status="cancelled")

    with pytest.raises(IntegrityError, match="FOREIGN KEY constraint failed"), session_factory.begin() as session:
        session.execute(delete(Event).where(Event.id == event_id))


def test_existing_event_table_gains_a_seat_version_without_losing_data(database_path, future_start):
    with closing(connect(database_path)) as connection, connection:
        connection.execute("""
            CREATE TABLE events (
                id INTEGER PRIMARY KEY, event_code TEXT NOT NULL, name TEXT NOT NULL,
                venue TEXT NOT NULL, category TEXT NOT NULL, starts_at DATETIME NOT NULL,
                ticket_price_cents INTEGER NOT NULL, seats_available INTEGER NOT NULL
            )
        """)
        connection.execute(
            "INSERT INTO events VALUES (1, 'EXISTING', 'Existing event', 'Hall', 'concert', ?, 1999, 12)",
            (future_start.replace(tzinfo=None).isoformat(sep=" "),),
        )

    with open_database() as factory, factory() as session:
        row = session.execute(text("SELECT event_code, seats_available, seat_version FROM events WHERE id = 1")).one()

    assert tuple(row) == ("EXISTING", 12, 0)


@pytest.mark.parametrize("use_stale_version", [False, True], ids=["no-version", "stale-version"])
def test_admin_update_cannot_undo_a_seat_addition(client, headers, event_data, seed_event, use_stale_version):
    event_id = seed_event()
    added = client.post(f"/api/events/{event_id}/add-seats", json={"seats": 5}, headers=headers["admin"])
    assert added.status_code == 200, added.text
    assert added.json()["seats_available"] == 45

    params = {"expected_seat_version": 0} if use_stale_version else {}
    stale = client.put(f"/api/events/{event_id}", json=event_data, params=params, headers=headers["admin"])
    assert stale.status_code == 409, stale.text

    current = client.put(
        f"/api/events/{event_id}",
        json=event_data,
        params={"expected_seat_version": added.json()["seat_version"]},
        headers=headers["admin"],
    )
    assert current.status_code == 200, current.text
    assert current.json()["seats_available"] == 40


def test_admin_update_rejects_a_stale_seat_version_even_after_the_count_returns_to_its_old_value(
    client, headers, event_data, seed_event
):
    event_id = seed_event()
    booked = client.post(f"/api/events/{event_id}/book", json={"tickets": 2}, headers=headers["owner"])
    assert booked.status_code == 201, booked.text
    booking_id = booked.json()["id"]
    cancelled = client.post(f"/api/bookings/{booking_id}/cancel", headers=headers["owner"])
    assert cancelled.status_code == 200, cancelled.text

    stale = client.put(
        f"/api/events/{event_id}", json=event_data, params={"expected_seat_version": 0}, headers=headers["admin"]
    )
    assert stale.status_code == 409, stale.text

    metadata = client.put(f"/api/events/{event_id}", json={**event_data, "name": "New name"}, headers=headers["admin"])
    assert metadata.status_code == 200, metadata.text
    assert (metadata.json()["seats_available"], metadata.json()["seat_version"]) == (40, 2)


@pytest.mark.parametrize("change", ["book", "cancel"])
def test_admin_seat_addition_and_booking_changes_both_persist(
    client, headers, users, seed_event, seed_booking, session_factory, change
):
    event_id = seed_event(seats_available=5)
    booking_id = seed_booking(event_id, users["owner"]) if change == "cancel" else None

    def send(actor):
        if actor == "admin":
            return client.post(f"/api/events/{event_id}/add-seats", json={"seats": 3}, headers=headers["admin"])
        if change == "book":
            return client.post(f"/api/events/{event_id}/book", json={"tickets": 2}, headers=headers["owner"])
        return client.post(f"/api/bookings/{booking_id}/cancel", headers=headers["owner"])

    added, changed = send_together(send, ["admin", "owner"])

    assert added.status_code == 200, added.text
    assert changed.status_code == (201 if change == "book" else 200), changed.text
    seats, (booking,) = inventory_and_bookings(session_factory, event_id)
    assert (seats, booking.status) == ((6, "confirmed") if change == "book" else (10, "cancelled"))


@pytest.mark.parametrize("operation", ["add-seats", "update"])
def test_admin_seat_changes_leave_capacity_to_restore_confirmed_tickets(
    client, headers, users, event_data, seed_event, seed_booking, session_factory, operation
):
    available = SQLITE_INTEGER_MAX - 2
    event_id = seed_event(seats_available=available)
    seed_booking(event_id, users["owner"])
    before = inventory_and_bookings(session_factory, event_id)

    if operation == "add-seats":
        response = client.post(f"/api/events/{event_id}/add-seats", json={"seats": 1}, headers=headers["admin"])
    else:
        response = client.put(
            f"/api/events/{event_id}", json={**event_data, "seats_available": available + 1}, headers=headers["admin"]
        )

    assert response.status_code == 422, response.text
    assert inventory_and_bookings(session_factory, event_id) == before


def test_booking_rejects_a_total_that_cannot_fit_in_sqlite(client, headers, seed_event, session_factory):
    event_id = seed_event(seats_available=5, ticket_price_cents=SQLITE_INTEGER_MAX)

    response = client.post(f"/api/events/{event_id}/book", json={"tickets": 2}, headers=headers["owner"])

    assert response.status_code == 409, response.text
    assert "total" in response.json()["detail"].lower()
    assert inventory_and_bookings(session_factory, event_id) == (5, [])


@pytest.mark.parametrize(
    ("path", "method", "expected"),
    [
        ("/api/events/{event_id}/book", "post", {"201", "401", "404", "409", "422"}),
        ("/api/bookings/me", "get", {"200", "401"}),
        ("/api/bookings/{booking_id}/cancel", "post", {"200", "401", "403", "404", "409", "422"}),
        ("/api/events/{event_id}", "delete", {"204", "401", "403", "404", "409"}),
    ],
)
def test_openapi_documents_booking_responses(client, path, method, expected):
    schema = client.get("/openapi.json").json()

    responses = schema["paths"][path][method]["responses"]
    assert expected <= responses.keys()
    assert "501" not in responses
