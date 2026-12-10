from datetime import datetime

from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(unique=True)
    password_hash: Mapped[str]
    is_admin: Mapped[bool]


class Event(Base):
    __tablename__ = "events"

    id: Mapped[int] = mapped_column(primary_key=True)
    event_code: Mapped[str]
    name: Mapped[str]
    venue: Mapped[str]
    category: Mapped[str]
    starts_at: Mapped[datetime]
    ticket_price_cents: Mapped[int]
    seats_available: Mapped[int]
