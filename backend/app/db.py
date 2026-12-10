import os
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy import URL, create_engine, event, inspect
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.schema import CreateIndex

from .models import EVENT_CODE_INDEX, Base


DEFAULT_DATABASE_PATH = Path(__file__).resolve().parents[1] / "booking.sqlite3"


@contextmanager
def open_database() -> Iterator[sessionmaker[Session]]:
    path = os.environ.get("BOOKING_DATABASE_PATH", str(DEFAULT_DATABASE_PATH))
    engine = create_engine(URL.create("sqlite", database=path))

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")

    try:
        with engine.begin() as connection:
            Base.metadata.create_all(connection)
            # Tables created before event management may not have the code index yet.
            connection.execute(CreateIndex(EVENT_CODE_INDEX, if_not_exists=True))
            columns = inspect(connection).get_columns("events")
            if "seat_version" not in {column["name"] for column in columns}:
                connection.exec_driver_sql("ALTER TABLE events ADD COLUMN seat_version INTEGER NOT NULL DEFAULT 0")
        yield sessionmaker(engine)
    finally:
        engine.dispose()


def get_session(request: Request) -> Iterator[Session]:
    with request.app.state.session_factory() as session:
        yield session


DatabaseSession = Annotated[Session, Depends(get_session)]
