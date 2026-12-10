import getpass
import sys
import warnings

from pydantic import ValidationError

from .accounts import DuplicateEmailError, create_user
from .db import open_database
from .schemas import Registration


def main() -> int:
    try:
        email = input("Admin email: ")
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            password = getpass.getpass("Password: ")
            confirmation = getpass.getpass("Confirm password: ")
    except (EOFError, KeyboardInterrupt, getpass.GetPassWarning):
        print("Use an interactive terminal with hidden password input.", file=sys.stderr)
        return 1

    if password != confirmation:
        print("Passwords do not match.", file=sys.stderr)
        return 1

    try:
        registration = Registration(email=email, password=password)
    except ValidationError as exc:
        for error in exc.errors(include_input=False):
            print(f"{error['loc'][0]}: {error['msg']}", file=sys.stderr)
        return 1

    try:
        with open_database() as session_factory, session_factory() as session:
            create_user(session, registration, is_admin=True)
    except DuplicateEmailError as exc:
        print(exc, file=sys.stderr)
        return 1

    print("Admin account created.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
