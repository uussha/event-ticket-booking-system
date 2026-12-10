from secrets import token_urlsafe

from pwdlib import PasswordHash
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .models import User
from .schemas import Credentials, Registration


password_hash = PasswordHash.recommended()
# Run a password check for unknown emails too, so login failures do similar work.
DUMMY_PASSWORD_HASH = password_hash.hash(token_urlsafe(32))


class DuplicateEmailError(Exception):
    pass


def create_user(session: Session, registration: Registration, *, is_admin: bool = False) -> User:
    user = User(
        email=registration.email.lower(),
        password_hash=password_hash.hash(registration.password.get_secret_value()),
        is_admin=is_admin,
    )
    session.add(user)
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        raise DuplicateEmailError("An account with this email already exists.") from exc
    return user


def authenticate_user(session: Session, credentials: Credentials) -> User | None:
    user = session.scalar(select(User).where(User.email == credentials.email.lower()))
    stored_hash = user.password_hash if user is not None else DUMMY_PASSWORD_HASH
    if not password_hash.verify(credentials.password.get_secret_value(), stored_hash):
        return None
    return user
