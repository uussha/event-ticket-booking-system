import os
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session, sessionmaker

from .db import open_database
from .routes.auth import router as auth_router
from .schemas import ErrorResponse
from .security import BEARER_CHALLENGE_HEADERS, require_admin, require_user


def create_app(
    *, session_factory: sessionmaker[Session] | None = None, jwt_secret: str | None = None
) -> FastAPI:
    if jwt_secret is None:
        jwt_secret = os.environ.get("BOOKING_JWT_SECRET", "")
    if len(jwt_secret.strip().encode("utf-8")) < 32:
        raise RuntimeError("Set BOOKING_JWT_SECRET to a random secret of at least 32 bytes.")

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if session_factory is not None:
            app.state.session_factory = session_factory
            yield
        else:
            with open_database() as persistent_session_factory:
                app.state.session_factory = persistent_session_factory
                yield

    app = FastAPI(title="Event Ticket Booking System", lifespan=lifespan)
    app.state.jwt_secret = jwt_secret
    app.include_router(auth_router)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        # Leave submitted values such as passwords out of validation responses.
        errors = [{key: error[key] for key in ("loc", "msg", "type")} for error in exc.errors()]
        return JSONResponse(status_code=422, content={"detail": errors})

    event_responses = {
        401: {
            "model": ErrorResponse,
            "description": "The bearer token is missing, invalid, or expired.",
            "headers": BEARER_CHALLENGE_HEADERS,
        },
        501: {"model": ErrorResponse, "description": "Event management is not implemented yet."},
    }

    admin_event_responses = {
        **event_responses,
        403: {"model": ErrorResponse, "description": "Admin access is required."},
    }

    @app.get("/api/events", status_code=501, dependencies=[Depends(require_user)], responses=event_responses)
    @app.get(
        "/api/events/search", status_code=501, dependencies=[Depends(require_user)], responses=event_responses
    )
    @app.post(
        "/api/events",
        status_code=501,
        dependencies=[Depends(require_admin)],
        responses=admin_event_responses,
    )
    @app.put(
        "/api/events/{event_id}",
        status_code=501,
        dependencies=[Depends(require_admin)],
        responses=admin_event_responses,
    )
    @app.delete(
        "/api/events/{event_id}",
        status_code=501,
        dependencies=[Depends(require_admin)],
        responses=admin_event_responses,
    )
    @app.post(
        "/api/events/{event_id}/add-seats",
        status_code=501,
        dependencies=[Depends(require_admin)],
        responses=admin_event_responses,
    )
    def not_implemented() -> None:
        raise HTTPException(status_code=501, detail="Not implemented")

    return app
