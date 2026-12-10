from datetime import UTC, datetime, timedelta
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .db import DatabaseSession
from .models import User


JWT_ALGORITHM = "HS256"
TOKEN_LIFETIME = timedelta(minutes=30)
BEARER_CHALLENGE = "Bearer"
BEARER_CHALLENGE_HEADERS = {
    "WWW-Authenticate": {
        "description": "Bearer authentication challenge.",
        "schema": {"type": "string", "example": BEARER_CHALLENGE},
    }
}
bearer = HTTPBearer(auto_error=False)


def create_access_token(user_id: int, jwt_secret: str) -> str:
    claims = {"sub": str(user_id), "exp": datetime.now(UTC) + TOKEN_LIFETIME}
    return jwt.encode(claims, jwt_secret, algorithm=JWT_ALGORITHM)


def unauthorized(detail: str = "A valid bearer token is required.") -> HTTPException:
    return HTTPException(status_code=401, detail=detail, headers={"WWW-Authenticate": BEARER_CHALLENGE})


def require_user(
    request: Request,
    session: DatabaseSession,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> User:
    if credentials is None:
        raise unauthorized()

    try:
        claims = jwt.decode(
            credentials.credentials,
            request.app.state.jwt_secret,
            algorithms=[JWT_ALGORITHM],
            options={"require": ["sub", "exp"]},
        )
        user_id = int(claims["sub"])
    except (jwt.InvalidTokenError, TypeError, ValueError):
        raise unauthorized() from None

    # SQLite row IDs are signed 64-bit integers.
    if not 0 < user_id < 2**63:
        raise unauthorized()
    user = session.get(User, user_id)
    if user is None:
        raise unauthorized()
    return user


def require_admin(user: Annotated[User, Depends(require_user)]) -> None:
    if not user.is_admin:
        raise HTTPException(status_code=403, detail="Admin access is required.")
