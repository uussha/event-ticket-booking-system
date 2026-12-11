# EventHub

EventHub is a full-stack event ticket booking system built for the Incubyte TDD kata. Customers can find events, book tickets, and manage their bookings. Admins manage event details and seat availability from a separate dashboard.

## Features

- Register, sign in, and sign out. Expired sessions return users to sign-in with a message.
- Browse upcoming events, including sold-out events. Combine name, venue, category, date, and price filters. Event cards show the event code, name, category, venue, local start time, ticket price, and remaining seats.
- Choose a ticket quantity and review the estimated total before booking. Booking is disabled for sold-out events and events that have started.
- View confirmed and cancelled bookings with their original totals. Cancel eligible bookings before the event starts.
- Create, edit, and delete events and add seats in the Admin Dashboard. Management controls are available only to admins.

## Stack and architecture

The backend uses Python 3.14, FastAPI, SQLAlchemy, and file-backed SQLite. It uses PyJWT for bearer tokens and Argon2id for password hashing. The frontend uses JavaScript, React, React Router, Vite, HTML5, CSS3, and Tailwind CSS. Tests use Pytest and coverage.py on the backend and Vitest and React Testing Library on the frontend.

The React SPA sends JSON requests through its shared API client. In development, Vite forwards `/api` requests to FastAPI. FastAPI validates inputs and permissions, then uses SQLAlchemy to read or update SQLite. The backend remains responsible for authorization, pricing, and inventory decisions.

```text
backend/app/         FastAPI routes, schemas, database models, auth, and admin CLI
backend/tests/       Pytest API and database tests
frontend/src/        React pages, shared UI, API client, and auth state
frontend/src/test/   Vitest and React Testing Library tests
docs/reports/        Backend coverage and backend/frontend JUnit XML results
docs/screenshots/    Screenshots from manual browser testing
prompts/             Destination for original AI conversations
```

## Run locally

The commands below use PowerShell and were verified with Python 3.14.0, Node.js 24.13.0, and npm 11.6.2.

### Start the backend

From the repository root, create the virtual environment, install dependencies, and start FastAPI.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
$env:BOOKING_JWT_SECRET = .\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(32))"
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:create_app --factory
```

Swagger UI is available at [127.0.0.1:8000/docs](http://127.0.0.1:8000/docs). The API and admin command use `backend/booking.sqlite3` by default. If you set `BOOKING_DATABASE_PATH`, use the same value in the API and admin shells. Keep the signing secret outside Git. Generating a new signing secret invalidates existing tokens.

### Start the frontend

In a second terminal, start Vite from the repository root.

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Open [localhost:5173](http://localhost:5173). Vite forwards `/api` to `http://127.0.0.1:8000`. Set `EVENTHUB_API_TARGET` before starting Vite if FastAPI runs at a different address.

### Create an admin account

From the repository root in an interactive terminal, run the admin command. Enter an unused email address, then enter and confirm a password of at least 12 characters at the hidden prompts.

```powershell
.\.venv\Scripts\python.exe -m backend.app.create_admin
```

Sign in with that account and open **Admin Dashboard**. Public registration creates customer accounts.

## API endpoints

| Method and path | Access | Request and result |
|---|---|---|
| `POST /api/auth/register` | Public | Email and password. Returns the new user with `201`. |
| `POST /api/auth/login` | Public | Email and password. Returns a bearer token and user profile with `200`. |
| `GET /api/events` | Signed in | Returns upcoming events with `200`. |
| `GET /api/events/search` | Signed in | Returns matching events or an empty list with `200`. |
| `POST /api/events` | Admin | Complete event body. Returns the new event with `201`. |
| `PUT /api/events/{event_id}` | Admin | Complete event body. Returns the updated event with `200`. |
| `DELETE /api/events/{event_id}` | Admin | Returns `204` after deleting an eligible event. |
| `POST /api/events/{event_id}/add-seats` | Admin | `{"seats": 50}` with a positive integer. Returns the updated event with `200`. |
| `POST /api/events/{event_id}/book` | Signed in | `{"tickets": 2}` with a positive integer. Returns the confirmed booking with `201`. |
| `GET /api/bookings/me` | Signed in | Returns the caller's confirmed and cancelled bookings, newest first, with `200`. |
| `POST /api/bookings/{booking_id}/cancel` | Booking owner | No body. Returns the cancelled booking with `200`. |

Send `Authorization: Bearer <access_token>` to protected endpoints. Login returns `access_token`, `token_type`, and `user` with `id`, `email`, and `is_admin`. Passwords and password hashes are excluded from responses.

Create and update accept the following event fields. Event responses add `id` and `seat_version`.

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

Search accepts any combination of `name`, `venue`, `category`, `date_from`, `date_to`, `min_price`, and `max_price`. Name and venue allow partial matches. Category uses a full match. Date and price bounds are inclusive. Search can return events that have started. The upcoming list excludes them, and the API rejects attempts to book them.

Booking responses include `id`, `event_id`, `tickets`, `total_price`, `booked_at`, `status`, and the current details of the nested `event`. The stored booking also references its owner. The total reflects the ticket price at the time of booking and stays fixed if the event price changes.

The API returns `401` for missing, expired, or invalid credentials on protected requests, `403` for insufficient permissions, `404` for unknown records, `409` for business rule conflicts, and `422` for invalid input. Application errors have a string `detail`. Validation errors have an array of field errors. See Swagger UI for endpoint-specific responses.

## Implementation decisions

- **Authentication and authorization.** Passwords are hashed with Argon2id. JWTs expire after 30 minutes and require sign-in again. The frontend stores its session in the current browser tab, then clears it on sign-out or expiry. The login profile determines navigation visibility, and the API checks permissions against the database.
- **Prices and time.** SQLite stores prices and booking totals as integer cents. Send fractional prices as decimal strings such as `"19.99"`. A fractional JSON number is rejected. The API returns prices as decimal strings. The frontend uses local time in forms and display, and the API normalizes timestamps to UTC. Event times and date filters sent to the API must include a timezone.
- **Booking and cancellation.** A booking reduces available seats and stores a confirmed record in one transaction. A cancellation marks a confirmed booking as cancelled and restores seats in one transaction. Conditional writes prevent overbooking and repeated seat restoration. A failed transaction rolls back both changes. Cancellation is reserved for the booking owner and must happen before the event starts.
- **Admin inventory changes.** Booking, cancellation, and seat additions advance the event's `seat_version`. The admin form sends the version it read as `?expected_seat_version=<version>` in its `PUT` request. A stale version returns `409`. The dashboard reloads the event so the admin can reopen the form and try again. Direct API callers must supply the current version for an absolute seat-count change once inventory has changed.
- **Event history.** The database enforces unique event codes and booking foreign keys. Deleting an event with booking history returns `409`, including when all its bookings have been cancelled.

## Testing

The backend tests use temporary SQLite databases. The frontend tests cover sign-in and permissions, event browsing and filters, booking and cancellation, and admin management.

From the repository root, run the backend suite. The fresh temporary directory and disabled Pytest cache avoid the Windows permissions issue encountered during testing.

```powershell
$testTemp = Join-Path $env:TEMP ('booking-tests-' + [guid]::NewGuid().ToString())
.\.venv\Scripts\python.exe -m pytest --basetemp "$testTemp" -p no:cacheprovider -v
```

From `frontend/`, run the frontend suite and production build.

```powershell
npm.cmd test
npm.cmd run build
```

### Verified results

The independent results below are from the project's author. The reports were generated in a separate run against the application at `cd8cb6c`.

| Check | Independent run | Report or verification run |
|---|---|---|
| Backend tests | 181 passed in 17.18 s | 181 passed in 10.57 s |
| Frontend tests | 53 passed in 9.93 s | 53 passed in 12.31 s |
| Vite production build | Passed in 172 ms | Passed in 190 ms |

Backend line and branch coverage is **95.89%** for `backend/app`. The report shows uncovered lines for admin CLI validation and its entry point, JWT user lookup edge cases, event write conflict paths, and the defensive cancellation restore failure case.

Independent browser testing covered customer registration and sign-in, admin sign-in, event creation and editing, seat-count edits and additions, deletion, duplicate event codes, venue filtering, ticket booking and total calculation, booking history, cancellation and seat restoration, and sold-out restrictions. The responsive layout was checked with Chrome's iPhone 16 Pro Max emulator. The working tree was clean before the screenshots were added.

### Test reports

- [Backend coverage report](docs/reports/backend-coverage.txt)
- [Backend Pytest JUnit XML](docs/reports/backend-pytest.xml)
- [Frontend Vitest JUnit XML](docs/reports/frontend-vitest.xml)

To regenerate the backend reports, run this from the repository root. The command removes the workstation hostname from the XML.

```powershell
.\.venv\Scripts\python.exe -m pip install -r backend/requirements-dev.txt
$testTemp = Join-Path $env:TEMP ('booking-tests-' + [guid]::NewGuid().ToString())
$backendReport = 'docs/reports/backend-pytest.xml'
.\.venv\Scripts\python.exe -m coverage run -m pytest --basetemp "$testTemp" -p no:cacheprovider --junitxml "$backendReport"
if ($LASTEXITCODE -ne 0) { throw 'Backend tests failed.' }
.\.venv\Scripts\python.exe -m coverage report | Set-Content -Encoding ascii -LiteralPath 'docs/reports/backend-coverage.txt'
[xml]$backendJUnit = Get-Content -LiteralPath $backendReport -Raw
$backendJUnit.SelectSingleNode('/testsuites/testsuite').RemoveAttribute('hostname')
$backendJUnit.Save((Resolve-Path -LiteralPath $backendReport).Path)
```

To regenerate the frontend report and remove its workstation hostname, run this from `frontend/`.

```powershell
npm.cmd test -- --reporter=default --reporter=junit --outputFile.junit=../docs/reports/frontend-vitest.xml
if ($LASTEXITCODE -ne 0) { throw 'Frontend tests failed.' }
$frontendReport = (Resolve-Path -LiteralPath '../docs/reports/frontend-vitest.xml').Path
$frontendJUnit = [System.IO.File]::ReadAllText($frontendReport)
[System.IO.File]::WriteAllText($frontendReport, ($frontendJUnit -replace ' hostname="[^"]*"', ''))
```

## Screenshots

These screenshots were captured during manual testing.

![Explore Events showing results filtered by venue](docs/screenshots/search-filter.png)

| View | Screenshot |
|---|---|
| Explore Events filtered by venue | [Search and filters](docs/screenshots/search-filter.png) |
| Ticket quantity and estimated total | [Book Tickets dialog](docs/screenshots/book-tickets.png) |
| Confirmed booking with its original total | [My Bookings](docs/screenshots/my-bookings.png) |
| Booking retained with a cancelled status | [Cancelled booking](docs/screenshots/cancelled-booking.png) |
| Upcoming events and management controls | [Admin Dashboard](docs/screenshots/admin-dashboard.png) |
| Responsive Explore Events in Chrome's iPhone 16 Pro Max emulator | [Mobile view](docs/screenshots/mobile-view.png) |

## My AI Usage

**ChatGPT** helped me understand the assessment requirements, plan development step by step, and get guidance on what to verify. I used **OpenAI Codex** to review the assessment and repository, implement the backend and frontend, write and run tests, debug problems using TDD, and prepare test reports and documentation.

AI helped me break the work into manageable steps and use TDD to implement and fix features. I independently ran the automated tests and build, manually tested the customer and admin workflows, checked the responsive layout in Chrome, and made decisions to keep the project simple and focused on the requirements.

Before submission, I will include every ChatGPT and Codex session used for the assessment in [`prompts/`](prompts/) as an original export, an original saved file, or a public share link. On this Windows setup, Codex saves threads as `rollout-*.jsonl` files under `%USERPROFILE%\.codex\sessions`. If a tool cannot export or store history, the assessment calls for a complete copy of the conversation in `prompts/` with the tool identified. The assessment permits redacting credentials, personal information, and local file paths.

### Git Author Attribution Correction

During final submission verification, I discovered that my local Git configuration was using my friend's name and email. I corrected the author and committer metadata to reflect my own GitHub identity. This correction preserved the original development dates, code changes, commit messages, TDD sequence, and AI co-authorship trailers. Only the identity metadata and resulting commit hashes changed.

### AI Co-author Attribution Note

The assessment specifies `AI@users.noreply.github.com` for AI co-authorship. GitHub appears to associate this email with the existing account @ai (Andrey Sitnik). He has not participated in the development of this project. The actual AI tools used were ChatGPT and OpenAI Codex.
