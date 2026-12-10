# Event Ticket Booking System

An Incubyte assessment project for browsing events and booking tickets. The planned stack is FastAPI, SQLAlchemy, SQLite, React, Vite, and Tailwind CSS.

## Backend setup

From the repository root in PowerShell, with Python 3.14 installed, run the following commands.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe -m pytest
```

The tests currently check the backend dependencies. Application development will follow Red-Green-Refactor.

If Pytest cannot access the Windows temporary directory, run `.\.venv\Scripts\python.exe -m pytest --basetemp .pytest_cache/setup-tmp` to keep its temporary files inside the project.

## Preserving Codex sessions

On this Windows setup, Codex saves each thread as a `rollout-*.jsonl` file under `%USERPROFILE%\.codex\sessions`. After finishing a thread, copy its matching JSONL file into `prompts/` in its original format. Record every thread used for the assessment. The assessment permits redacting credentials, personal information, and local file paths.

## My AI Usage

I used ChatGPT for planning and guidance. OpenAI Codex helped review the assessment, check dependency compatibility, and set up the repository and backend test environment. Complete session exports belong in `prompts/`. This section will be updated with a reflection before submission.
