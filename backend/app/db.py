import os
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy import URL, create_engine
from sqlalchemy.orm import Session, sessionmaker

from .models import Base


DEFAULT_DATABASE_PATH = Path(__file__).resolve().parents[1] / "booking.sqlite3"


@contextmanager
def open_database() -> Iterator[sessionmaker[Session]]:
    path = os.environ.get("BOOKING_DATABASE_PATH", str(DEFAULT_DATABASE_PATH))
    engine = create_engine(URL.create("sqlite", database=path))
    try:
        Base.metadata.create_all(engine)
        yield sessionmaker(engine)
    finally:
        engine.dispose()


def get_session(request: Request) -> Iterator[Session]:
    with request.app.state.session_factory() as session:
        yield session


DatabaseSession = Annotated[Session, Depends(get_session)]
