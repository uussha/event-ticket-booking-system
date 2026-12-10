from datetime import UTC, datetime
from decimal import Decimal
from typing import Annotated, Self

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    EmailStr,
    Field,
    SecretStr,
    StringConstraints,
    model_validator,
)

from .models import SQLITE_INTEGER_MAX, BookingStatus


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    password: SecretStr


class Registration(Credentials):
    password: SecretStr = Field(min_length=12)


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    is_admin: bool


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class ErrorResponse(BaseModel):
    detail: str


EventText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


def validate_price_input(value: object) -> object:
    if isinstance(value, float):
        raise ValueError("Send fractional ticket prices as decimal strings.")
    return value


TicketPrice = Annotated[
    Decimal,
    Field(ge=0, le=Decimal(SQLITE_INTEGER_MAX).scaleb(-2), decimal_places=2),
    BeforeValidator(validate_price_input, json_schema_input_type=str | int),
]


def normalize_utc(value: datetime) -> datetime:
    try:
        return value.astimezone(UTC)
    except OverflowError as exc:
        raise ValueError("Date and time must fit in the supported UTC range.") from exc


UTCDateTime = Annotated[AwareDatetime, AfterValidator(normalize_utc)]


class EventDetails(BaseModel):
    model_config = ConfigDict(extra="forbid")

    event_code: EventText
    name: EventText
    venue: EventText
    category: EventText
    starts_at: UTCDateTime
    ticket_price: TicketPrice
    seats_available: int = Field(strict=True, ge=0, le=SQLITE_INTEGER_MAX)


class EventResponse(EventDetails):
    id: int
    seat_version: int


class EventSearch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: EventText | None = None
    venue: EventText | None = None
    category: EventText | None = None
    date_from: UTCDateTime | None = None
    date_to: UTCDateTime | None = None
    min_price: TicketPrice | None = None
    max_price: TicketPrice | None = None

    @model_validator(mode="after")
    def validate_ranges(self) -> Self:
        if self.date_from is not None and self.date_to is not None and self.date_from > self.date_to:
            raise ValueError("date_from must be on or before date_to.")
        if self.min_price is not None and self.max_price is not None and self.min_price > self.max_price:
            raise ValueError("min_price must be less than or equal to max_price.")
        return self


class SeatAddition(BaseModel):
    model_config = ConfigDict(extra="forbid")

    seats: int = Field(strict=True, gt=0, le=SQLITE_INTEGER_MAX)


class BookingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tickets: int = Field(strict=True, gt=0, le=SQLITE_INTEGER_MAX)


class BookingResponse(BaseModel):
    id: int
    event_id: int
    tickets: int
    total_price: Decimal
    booked_at: UTCDateTime
    status: BookingStatus
    event: EventResponse
