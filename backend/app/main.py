from fastapi import FastAPI, HTTPException
from sqlalchemy.orm import Session, sessionmaker


def create_app(*, session_factory: sessionmaker[Session], jwt_secret: str) -> FastAPI:
    app = FastAPI(title="Event Ticket Booking System")
    app.state.session_factory = session_factory
    app.state.jwt_secret = jwt_secret

    @app.post("/api/auth/register")
    @app.post("/api/auth/login")
    @app.get("/api/events")
    @app.post("/api/events")
    def not_implemented() -> None:
        raise HTTPException(status_code=501, detail="Not implemented")

    return app
