from datetime import UTC, datetime
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path
from sqlalchemy import func, select, update

from ..db import DatabaseSession
from ..models import SQLITE_INTEGER_MAX, Booking, BookingStatus, Event, User
from ..schemas import BookingRequest, BookingResponse, ErrorResponse
from ..security import BEARER_CHALLENGE_HEADERS, require_user
from .events import NOT_FOUND_RESPONSE, EventId, event_response, sqlite_time


router = APIRouter(
    tags=["bookings"],
    responses={
        401: {
            "model": ErrorResponse,
            "description": "The bearer token is missing, invalid, or expired.",
            "headers": BEARER_CHALLENGE_HEADERS,
        },
    },
)
CurrentUser = Annotated[User, Depends(require_user)]
BookingId = Annotated[int, Path(gt=0, le=SQLITE_INTEGER_MAX)]


def sqlite_now():
    # Match the UTC datetime format stored by SQLAlchemy, including fractional seconds.
    # SQLite evaluates this clock after it obtains the write lock.
    return func.strftime("%Y-%m-%d %H:%M:%f", "now").concat("000")


def booking_response(booking: Booking, event: Event) -> BookingResponse:
    return BookingResponse(
        id=booking.id,
        event_id=booking.event_id,
        tickets=booking.tickets,
        total_price=Decimal(booking.total_price_cents).scaleb(-2),
        booked_at=booking.booked_at.replace(tzinfo=UTC),
        status=booking.status,
        event=event_response(event),
    )


@router.post(
    "/api/events/{event_id}/book",
    status_code=201,
    responses={
        **NOT_FOUND_RESPONSE,
        409: {
            "model": ErrorResponse,
            "description": "The event has started, has insufficient seats, or the total is too large.",
        },
    },
)
def book(event_id: EventId, request: BookingRequest, user: CurrentUser, session: DatabaseSession) -> BookingResponse:
    tickets = request.tickets
    statement = (
        update(Event)
        .where(
            Event.id == event_id,
            Event.starts_at > sqlite_now(),
            Event.seats_available >= tickets,
            Event.ticket_price_cents <= SQLITE_INTEGER_MAX // tickets,
        )
        .values(seats_available=Event.seats_available - tickets, seat_version=Event.seat_version + 1)
        .returning(Event)
    )
    event = session.scalars(statement).one_or_none()
    if event is None:
        current = session.get(Event, event_id)
        if current is None:
            raise HTTPException(status_code=404, detail="Event not found.")
        if current.starts_at <= sqlite_time(datetime.now(UTC)):
            raise HTTPException(status_code=409, detail="The event has already started.")
        if current.seats_available < tickets:
            raise HTTPException(status_code=409, detail="There are not enough seats available.")
        raise HTTPException(status_code=409, detail="The booking total exceeds the supported price.")

    booking = Booking(
        user_id=user.id,
        event_id=event_id,
        tickets=tickets,
        total_price_cents=event.ticket_price_cents * tickets,
        booked_at=sqlite_time(datetime.now(UTC)),
        status=BookingStatus.CONFIRMED,
    )
    session.add(booking)
    session.flush()
    response = booking_response(booking, event)
    session.commit()
    return response


@router.get("/api/bookings/me")
def my_bookings(user: CurrentUser, session: DatabaseSession) -> list[BookingResponse]:
    query = (
        select(Booking, Event)
        .join(Event, Booking.event_id == Event.id)
        .where(Booking.user_id == user.id)
        .order_by(Booking.booked_at.desc(), Booking.id.desc())
    )
    return [booking_response(booking, event) for booking, event in session.execute(query)]


@router.post(
    "/api/bookings/{booking_id}/cancel",
    responses={
        403: {"model": ErrorResponse, "description": "Only the booking owner can cancel it."},
        404: {"model": ErrorResponse, "description": "Booking not found."},
        409: {
            "model": ErrorResponse,
            "description": "The booking is cancelled, the event has started, or seats cannot be restored.",
        },
    },
)
def cancel(booking_id: BookingId, user: CurrentUser, session: DatabaseSession) -> BookingResponse:
    upcoming_event = (
        select(Event.id).where(Event.id == Booking.event_id, Event.starts_at > sqlite_now()).correlate(Booking).exists()
    )
    statement = (
        update(Booking)
        .where(
            Booking.id == booking_id,
            Booking.user_id == user.id,
            Booking.status == BookingStatus.CONFIRMED,
            upcoming_event,
        )
        .values(status=BookingStatus.CANCELLED)
        .returning(Booking)
    )
    booking = session.scalars(statement).one_or_none()
    if booking is None:
        current = session.get(Booking, booking_id)
        if current is None:
            raise HTTPException(status_code=404, detail="Booking not found.")
        if current.user_id != user.id:
            raise HTTPException(status_code=403, detail="Only the booking owner can cancel it.")
        if current.status == BookingStatus.CANCELLED:
            raise HTTPException(status_code=409, detail="The booking is already cancelled.")
        raise HTTPException(status_code=409, detail="The event has already started.")

    restore_seats = (
        update(Event)
        .where(Event.id == booking.event_id, Event.seats_available <= SQLITE_INTEGER_MAX - booking.tickets)
        .values(seats_available=Event.seats_available + booking.tickets, seat_version=Event.seat_version + 1)
        .returning(Event)
    )
    event = session.scalars(restore_seats).one_or_none()
    if event is None:
        raise HTTPException(status_code=409, detail="The booking's seats cannot be restored.")

    response = booking_response(booking, event)
    session.commit()
    return response
