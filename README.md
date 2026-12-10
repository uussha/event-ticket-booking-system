# EventHub

An Incubyte Event Ticket Booking System assessment project built with FastAPI, SQLAlchemy, SQLite, React, Vite, and Tailwind CSS.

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

An independent run of the booking and cancellation GREEN commit (`59964d0`) from the VS Code PowerShell terminal used the same workaround. All **176 tests passed in 8.85 seconds**, with zero failures or errors.

### Reproduce the backend reports

The committed [coverage report](docs/reports/backend-coverage.txt) and [Pytest XML report](docs/reports/backend-pytest.xml) record the backend review before the login profile was added. The coverage report measures lines and branches in `backend/app`. The XML omits the workstation hostname. Run the commands below to measure the current checkout.

From the repository root in PowerShell, run the following commands.

```powershell
.\.venv\Scripts\python.exe -m pip install -r backend/requirements-dev.txt
$backendReportDir = 'docs/reports'
New-Item -ItemType Directory -Force -Path $backendReportDir | Out-Null
$testTemp = Join-Path $env:TEMP ('booking-tests-' + [guid]::NewGuid().ToString())
$backendPytestReport = Join-Path $backendReportDir 'backend-pytest.xml'
.\.venv\Scripts\python.exe -m coverage run -m pytest --basetemp "$testTemp" -p no:cacheprovider --junitxml "$backendPytestReport"
if ($LASTEXITCODE -ne 0) { throw 'Backend tests failed.' }
.\.venv\Scripts\python.exe -m coverage report | Set-Content -Encoding ascii -LiteralPath (Join-Path $backendReportDir 'backend-coverage.txt')
[xml]$backendJUnit = Get-Content -LiteralPath $backendPytestReport -Raw
$backendJUnit.SelectSingleNode('/testsuites/testsuite').RemoveAttribute('hostname')
$backendJUnit.Save((Resolve-Path -LiteralPath $backendPytestReport).Path)
```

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

## Run the frontend

Start FastAPI using the commands above. In a second PowerShell terminal, run the following from the repository root. The frontend was verified with Node.js 24.13.0 and npm 11.6.2.

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Open `http://localhost:5173`. Vite forwards `/api` requests to FastAPI at `http://127.0.0.1:8000`. Set `$env:EVENTHUB_API_TARGET` before starting Vite if FastAPI uses a different address. For a production deployment, serve the built SPA with a same-origin `/api` proxy and an `index.html` fallback for frontend routes.

From `frontend/`, run the Vitest suite and build the production files.

```powershell
npm.cmd test
npm.cmd run build
```

Registration and sign-in are connected to FastAPI. EventHub stores the signed-in session in the current browser tab and redirects to sign-in when the token expires. Sign-out clears that tab's session.

**Explore Events** loads upcoming events from FastAPI. Search combines name, venue, category, dates, and prices. The date range covers the selected days in the browser's local timezone, and clearing filters reloads upcoming events. Event cards show the current ticket price and availability. The ticket dialog shows the estimated total before submission and refreshes the active listing after a successful booking or an inventory conflict.

**My Bookings** shows confirmed and cancelled bookings with the original booking total. Eligible bookings can be cancelled after confirmation. The page refreshes booking history after cancellation, and Explore fetches the updated seat counts when you return to it.

**Admin Dashboard** lists upcoming events and lets admins create and edit events, add seats, and confirm deletions. The event form uses your browser's local timezone and sends ticket prices as decimal strings. Edits submit the event's `seat_version` as `expected_seat_version`. If a booking, cancellation, or seat addition changes availability first, the dashboard shows the conflict and reloads the event so you can reopen the form and retry. Events with booking history cannot be deleted, even if all bookings have been cancelled.

## Create an admin account

Run the command from an interactive PowerShell terminal. Enter an email address, then enter and confirm a password at the hidden prompts.

```powershell
.\.venv\Scripts\python.exe -m backend.app.create_admin
```

Use an email address that has no existing account. Then sign in to EventHub with that account and open **Admin Dashboard**. Public registration always creates a normal user.

## Event management API

| Method and path | Access | Success response |
|---|---|---|
| `GET /api/events` | Signed in | `200` with upcoming events, including sold-out events |
| `GET /api/events/search` | Signed in | `200` with matching events or `[]` |
| `POST /api/events` | Admin | `201` with the created event |
| `PUT /api/events/{event_id}` | Admin | `200` with the updated event |
| `DELETE /api/events/{event_id}` | Admin | `204` with an empty body |
| `POST /api/events/{event_id}/add-seats` | Admin | `200` with the event and its new seat count |

Create and update accept a complete event body. Use a timezone-aware ISO 8601 timestamp and send fractional ticket prices as decimal strings to preserve their exact value. A floating-point JSON price returns `422`.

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

## Frontend integration

- Use `expected_seat_version` for absolute seat-count edits after inventory changes. On a stale version conflict, fetch the latest event from the list or search before retrying. The `PUT` body takes the editable event fields only.
- Login returns `access_token`, `token_type`, and a `user` object with `id`, `email`, and `is_admin`. The app uses this profile to display the relevant navigation. The API checks the role in SQLite on every admin request and returns `403` when access is denied.
- Tokens expire after 30 minutes and have no refresh endpoint. A `401` means the request needs a valid sign-in.
- Search can include events that have already started. Use `starts_at` and `seats_available` to disable booking, and use `starts_at` and booking `status` to determine when cancellation is available. Refresh inventory after a booking, cancellation, or availability conflict.
- Documented application errors use `detail` as a string, and `422` validation responses use an array of field errors.

## Preserving Codex sessions

On this Windows setup, Codex saves each thread as a `rollout-*.jsonl` file under `%USERPROFILE%\.codex\sessions`. After finishing a thread, copy its matching JSONL file into `prompts/` in its original format. Record every thread used for the assessment. The assessment permits redacting credentials, personal information, and local file paths.

## My AI Usage

I used ChatGPT for planning and guidance. OpenAI Codex helped review the assessment, check dependencies, and set up the repository. I also used Codex to draft and run RED tests, implement and review the backend APIs, generate the backend reports, and build and test the EventHub authentication and customer booking flows. Complete session exports belong in `prompts/`. This section will be updated with a reflection before submission.
