# Event Ticket Booking System

An Incubyte assessment project for browsing events and booking tickets. The planned stack is FastAPI, SQLAlchemy, SQLite, React, Vite, and Tailwind CSS.

## Backend setup

From the repository root in PowerShell, with Python 3.14 installed, run the following commands.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe -m pytest
```

The tests cover backend setup, authentication, the admin command, event management, booking, and cancellation. They use temporary SQLite databases.

If Pytest cannot access the Windows temporary directory, run `.\.venv\Scripts\python.exe -m pytest --basetemp .pytest_cache/setup-tmp` to keep its temporary files inside the project.

If Pytest cannot write to `.pytest_cache` on Windows, use a fresh directory under `$env:TEMP` and disable the cache plugin.

```powershell
$testTemp = Join-Path $env:TEMP ("booking-tests-" + [guid]::NewGuid().ToString())
.\.venv\Scripts\python.exe -m pytest --basetemp "$testTemp" -p no:cacheprovider -v
```

An independent run of the event management GREEN commit (`03ed17e`) from the VS Code PowerShell terminal used the command above. All **115 tests passed in 6.30 seconds**, with zero failures or errors.

## Run the API

From the repository root, generate a JWT signing secret for the current PowerShell session and start the API.

```powershell
$env:BOOKING_JWT_SECRET = .\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(32))"
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:create_app --factory
```

Open `http://127.0.0.1:8000/docs` to try the API. Registration and login accept an email address and password as JSON. Registration requires at least 12 password characters. Login returns a bearer token valid for 30 minutes. Use that token to authorize requests to the event API.

The API and admin command use `backend/booking.sqlite3` by default. Set `BOOKING_DATABASE_PATH` in both shells if you want to use a different SQLite file. Keep the signing secret outside Git. Generating a new secret invalidates previously issued tokens.

### Manual Swagger UI results

All six checks passed against the local FastAPI server.

| Request | Scenario | Observed result |
|---|---|---|
| `POST /api/auth/register` | Register a new user | `201 Created` |
| `POST /api/auth/register` | Register again with the same email | `409 Conflict` |
| `POST /api/auth/login` | Log in with valid credentials | `200 OK` with a JWT |
| `POST /api/auth/login` | Log in with an incorrect password | `401 Unauthorized` |
| `GET /api/events` | Send a request without a token | `401 Unauthorized` |
| `POST /api/events` | Send a request with a normal user's token | `403 Forbidden` |

## Create an admin account

Run the command from an interactive PowerShell terminal. Enter an email address, then enter and confirm a password at the hidden prompts.

```powershell
.\.venv\Scripts\python.exe -m backend.app.create_admin
```

Use an email address that has no existing account. Public registration always creates a normal user.

## Event management API

| Method and path | Access | Success response |
|---|---|---|
| `GET /api/events` | Signed in | `200` with upcoming events, including sold-out events |
| `GET /api/events/search` | Signed in | `200` with matching events or `[]` |
| `POST /api/events` | Admin | `201` with the created event |
| `PUT /api/events/{event_id}` | Admin | `200` with the updated event |
| `DELETE /api/events/{event_id}` | Admin | `204` with an empty body |
| `POST /api/events/{event_id}/add-seats` | Admin | `200` with the event and its new seat count |

Create and update accept a complete event body. Use a timezone-aware ISO 8601 timestamp and send the ticket price as a decimal string to preserve its exact value.

```json
{
  "event_code": "RIVER-JAZZ",
  "name": "Sunset Jazz",
  "venue": "Riverside Hall",
  "category": "concert",
  "starts_at": "2030-06-01T18:00:00+05:30",
  "ticket_price": "19.99",
  "seats_available": 40
}
```

Event responses include these fields plus `id` and `seat_version`. The API returns timestamps in UTC and prices as decimal strings. SQLite stores each price in integer cents. To add seats, send `{"seats": 50}` with a positive whole number.

Search matches stored events using any combination of `name`, `venue`, `category`, `date_from`, `date_to`, `min_price`, and `max_price`. Name and venue support partial matches. Category matches the full value. Date and price bounds are inclusive.

The API returns `401` for missing or invalid tokens, `403` for admin operations attempted by normal users, `404` for unknown event IDs, `409` for conflicts, and `422` for invalid inputs. Swagger documents the responses for each endpoint.

### Updating seat availability

Bookings, cancellations, and seat additions update the count in SQLite and advance `seat_version`. Event detail edits that submit the current count leave inventory alone. An admin changing the absolute count through `PUT` after the first inventory change must send the current version as `?expected_seat_version=2`, using the value returned by the API. A stale or missing version for that change returns `409`. Admin seat changes always leave room to restore the seats held by confirmed bookings.

### Event deletion and booking history

`DELETE /api/events/{event_id}` returns `409 Conflict` when any confirmed or cancelled booking references the event. Keeping the event record makes the user's booking history readable. SQLite foreign keys also reject deletions that would orphan a booking.

## Booking API

All three endpoints require a bearer token.

| Method and path | Request | Success response |
|---|---|---|
| `POST /api/events/{event_id}/book` | JSON body such as `{"tickets": 2}` | `201` with the confirmed booking |
| `GET /api/bookings/me` | No body | `200` with the caller's confirmed and cancelled bookings, newest first, or `[]` |
| `POST /api/bookings/{booking_id}/cancel` | No body | `200` with the cancelled booking |

The booking object includes `id`, `event_id`, `tickets`, `total_price`, `booked_at`, `status`, and a nested `event` with the current event details. `total_price` is a decimal string calculated from the ticket price at booking time. Later event price changes leave it unchanged. `booked_at` is returned in UTC, and `status` is `confirmed` or `cancelled`.

Ticket quantities must be positive JSON integers. Invalid input returns `422`, and unavailable seats or an event that has already started return `409`. Only the booking owner can cancel, and only before the event starts. A non-owner receives `403`, including an admin. Repeated cancellation returns `409`. An unknown event or booking returns `404`.

Each booking or cancellation commits the inventory and booking record together. The seat decrement checks availability inside the update, and cancellation changes only a confirmed booking before restoring its seats. Failed writes roll back both changes.

## Preserving Codex sessions

On this Windows setup, Codex saves each thread as a `rollout-*.jsonl` file under `%USERPROFILE%\.codex\sessions`. After finishing a thread, copy its matching JSONL file into `prompts/` in its original format. Record every thread used for the assessment. The assessment permits redacting credentials, personal information, and local file paths.

## My AI Usage

I used ChatGPT for planning and guidance. OpenAI Codex helped review the assessment, check dependency compatibility, and set up the repository and backend test environment. Complete session exports belong in `prompts/`. This section will be updated with a reflection before submission.
