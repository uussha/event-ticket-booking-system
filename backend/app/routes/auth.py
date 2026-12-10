from fastapi import APIRouter, HTTPException, Request

from ..accounts import DuplicateEmailError, authenticate_user, create_user
from ..db import DatabaseSession
from ..models import User
from ..schemas import Credentials, ErrorResponse, Registration, TokenResponse, UserResponse
from ..security import BEARER_CHALLENGE_HEADERS, create_access_token, unauthorized


router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post(
    "/register",
    status_code=201,
    response_model=UserResponse,
    responses={409: {"model": ErrorResponse, "description": "An account with this email already exists."}},
)
def register(registration: Registration, session: DatabaseSession) -> User:
    try:
        return create_user(session, registration)
    except DuplicateEmailError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None


@router.post(
    "/login",
    responses={
        401: {
            "model": ErrorResponse,
            "description": "The email address or password is incorrect.",
            "headers": BEARER_CHALLENGE_HEADERS,
        },
    },
)
def login(credentials: Credentials, request: Request, session: DatabaseSession) -> TokenResponse:
    user = authenticate_user(session, credentials)
    if user is None:
        raise unauthorized("Incorrect email or password.")
    return TokenResponse(
        access_token=create_access_token(user.id, request.app.state.jwt_secret),
        user=UserResponse.model_validate(user),
    )
