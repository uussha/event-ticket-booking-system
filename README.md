# Event Ticket Booking System

An Incubyte assessment project for browsing events and booking tickets. The planned stack is FastAPI, SQLAlchemy, SQLite, React, Vite, and Tailwind CSS.

## Backend setup

From the repository root in PowerShell, with Python 3.14 installed, run the following commands.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe -m pytest
```

The tests cover backend setup, authentication, and the admin command. They use temporary SQLite databases.

If Pytest cannot access the Windows temporary directory, run `.\.venv\Scripts\python.exe -m pytest --basetemp .pytest_cache/setup-tmp` to keep its temporary files inside the project.

If Pytest cannot write to `.pytest_cache` on Windows, use a fresh directory under `$env:TEMP` and disable the cache plugin.

```powershell
$testTemp = Join-Path $env:TEMP ("booking-tests-" + [guid]::NewGuid().ToString())
.\.venv\Scripts\python.exe -m pytest --basetemp "$testTemp" -p no:cacheprovider -v
```

## Run the authentication API

From the repository root, generate a JWT signing secret for the current PowerShell session and start the API.

```powershell
$env:BOOKING_JWT_SECRET = .\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(32))"
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:create_app --factory
```

Open `http://127.0.0.1:8000/docs` to try registration and login. Both accept an email address and password as JSON. Registration requires at least 12 password characters. Login returns a bearer token valid for 30 minutes. Event endpoints currently check access and return `501` for authorized requests.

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

## Preserving Codex sessions

On this Windows setup, Codex saves each thread as a `rollout-*.jsonl` file under `%USERPROFILE%\.codex\sessions`. After finishing a thread, copy its matching JSONL file into `prompts/` in its original format. Record every thread used for the assessment. The assessment permits redacting credentials, personal information, and local file paths.

## My AI Usage

I used ChatGPT for planning and guidance. OpenAI Codex helped review the assessment, check dependency compatibility, and set up the repository and backend test environment. Complete session exports belong in `prompts/`. This section will be updated with a reflection before submission.
