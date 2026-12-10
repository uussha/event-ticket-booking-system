from datetime import UTC, datetime
from decimal import Decimal
from sqlite3 import SQLITE_CONSTRAINT_UNIQUE
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import DatabaseSession
from ..models import SQLITE_INTEGER_MAX, Event
from ..schemas import ErrorResponse, EventDetails, EventResponse, EventSearch, SeatAddition
from ..security import BEARER_CHALLENGE_HEADERS, require_admin, require_user


router = APIRouter(
    prefix="/api/events",
    tags=["events"],
    responses={
        401: {
            "model": ErrorResponse,
            "description": "The bearer token is missing, invalid, or expired.",
            "headers": BEARER_CHALLENGE_HEADERS,
        },
    },
)
ADMIN_RESPONSE = {403: {"model": ErrorResponse, "description": "Admin access is required."}}
NOT_FOUND_RESPONSE = {404: {"model": ErrorResponse, "description": "Event not found."}}
CONFLICT_RESPONSE = {409: {"model": ErrorResponse, "description": "An event with this code already exists."}}
EventId = Annotated[int, Path(gt=0, le=SQLITE_INTEGER_MAX)]


def sqlite_time(value: datetime) -> datetime:
    return value.astimezone(UTC).replace(tzinfo=None)


def price_in_cents(price: Decimal) -> int:
    return int(price * 100)


def event_values(details: EventDetails) -> dict:
    return {
        **details.model_dump(exclude={"starts_at", "ticket_price"}),
        "starts_at": sqlite_time(details.starts_at),
        "ticket_price_cents": price_in_cents(details.ticket_price),
    }


def event_response(event: Event) -> EventResponse:
    return EventResponse(
        id=event.id,
        event_code=event.event_code,
        name=event.name,
        venue=event.venue,
        category=event.category,
        starts_at=event.starts_at.replace(tzinfo=UTC),
        ticket_price=Decimal(event.ticket_price_cents).scaleb(-2),
        seats_available=event.seats_available,
    )


def code_conflict() -> HTTPException:
    return HTTPException(status_code=409, detail="An event with this event code already exists.")


def check_event_code(session: Session, event_code: str, event_id: int | None = None) -> None:
    existing_id = session.scalar(select(Event.id).where(Event.event_code == event_code))
    if existing_id is not None and existing_id != event_id:
        raise code_conflict()


def save_event(session: Session, event: Event) -> EventResponse:
    try:
        session.flush()
        response = event_response(event)
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        # The unique index also catches requests that raced past the application check.
        if getattr(exc.orig, "sqlite_errorcode", None) == SQLITE_CONSTRAINT_UNIQUE:
            raise code_conflict() from None
        raise
    return response


@router.get("", dependencies=[Depends(require_user)])
def list_events(session: DatabaseSession) -> list[EventResponse]:
    upcoming = select(Event).where(Event.starts_at > sqlite_time(datetime.now(UTC)))
    return [event_response(event) for event in session.scalars(upcoming.order_by(Event.starts_at, Event.id))]


@router.get("/search", dependencies=[Depends(require_user)])
def search_events(filters: Annotated[EventSearch, Query()], session: DatabaseSession) -> list[EventResponse]:
    query = select(Event)
    if filters.name is not None:
        query = query.where(Event.name.icontains(filters.name, autoescape=True))
    if filters.venue is not None:
        query = query.where(Event.venue.icontains(filters.venue, autoescape=True))
    if filters.category is not None:
        query = query.where(func.lower(Event.category) == filters.category.lower())
    if filters.date_from is not None:
        query = query.where(Event.starts_at >= sqlite_time(filters.date_from))
    if filters.date_to is not None:
        query = query.where(Event.starts_at <= sqlite_time(filters.date_to))
    if filters.min_price is not None:
        query = query.where(Event.ticket_price_cents >= price_in_cents(filters.min_price))
    if filters.max_price is not None:
        query = query.where(Event.ticket_price_cents <= price_in_cents(filters.max_price))
    return [event_response(event) for event in session.scalars(query.order_by(Event.starts_at, Event.id))]


@router.post(
    "", status_code=201, dependencies=[Depends(require_admin)], responses={**ADMIN_RESPONSE, **CONFLICT_RESPONSE}
)
def create_event(details: EventDetails, session: DatabaseSession) -> EventResponse:
    check_event_code(session, details.event_code)
    event = Event(**event_values(details))
    session.add(event)
    return save_event(session, event)


@router.put(
    "/{event_id}",
    dependencies=[Depends(require_admin)],
    responses={**ADMIN_RESPONSE, **NOT_FOUND_RESPONSE, **CONFLICT_RESPONSE},
)
def update_event(event_id: EventId, details: EventDetails, session: DatabaseSession) -> EventResponse:
    event = session.get(Event, event_id)
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found.")
    check_event_code(session, details.event_code, event_id)
    for field, value in event_values(details).items():
        setattr(event, field, value)
    return save_event(session, event)


@router.delete(
    "/{event_id}",
    status_code=204,
    response_class=Response,
    dependencies=[Depends(require_admin)],
    responses={**ADMIN_RESPONSE, **NOT_FOUND_RESPONSE},
)
def delete_event(event_id: EventId, session: DatabaseSession) -> None:
    deleted_id = session.scalar(delete(Event).where(Event.id == event_id).returning(Event.id))
    if deleted_id is None:
        raise HTTPException(status_code=404, detail="Event not found.")
    session.commit()


@router.post(
    "/{event_id}/add-seats", dependencies=[Depends(require_admin)], responses={**ADMIN_RESPONSE, **NOT_FOUND_RESPONSE}
)
def add_seats(event_id: EventId, addition: SeatAddition, session: DatabaseSession) -> EventResponse:
    # Increment in SQLite so concurrent requests use the latest seat count.
    statement = (
        update(Event)
        .where(Event.id == event_id, Event.seats_available <= SQLITE_INTEGER_MAX - addition.seats)
        .values(seats_available=Event.seats_available + addition.seats)
        .returning(Event)
    )
    event = session.scalars(statement).one_or_none()
    if event is None:
        if session.get(Event, event_id) is None:
            raise HTTPException(status_code=404, detail="Event not found.")
        raise HTTPException(
            status_code=422,
            detail=[{"loc": ["body", "seats"], "msg": "The new seat count is too large.", "type": "value_error"}],
        )
    response = event_response(event)
    session.commit()
    return response
