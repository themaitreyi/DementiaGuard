# AI Chat Backend (FastAPI)

A secure FastAPI backend that exposes `/api/chat` and proxies requests to OpenRouter (and optionally Gemini) without exposing API keys to the frontend.

## Features
- `/api/chat` accepts `{ messages: [{role, content}] }` and returns `{ reply }`.
- CORS enabled via `CORS_ORIGINS`.
- Uses `OPENROUTER_API_KEY` or optional `GEMINI_API_KEY` as fallback.
- Ready for free hosting on Render/Railway/Heroku.

## Environment
Copy `.env.example` to `.env` and set values:

```
OPENROUTER_API_KEY=... # from https://openrouter.ai/
OPENROUTER_BASE=https://openrouter.ai/api/v1
OPENROUTER_MODEL=openai/gpt-3.5-turbo
OPENROUTER_SITE_URL=https://your-frontend-domain.com
OPENROUTER_APP_NAME=DementiaGuard Chat
GEMINI_API_KEY= # optional fallback
CORS_ORIGINS=http://localhost:5173,https://your-frontend-domain.com
```

## Local Run
```
python -m venv .venv
. .venv/Scripts/activate  # Windows PowerShell: .venv\\Scripts\\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```
Open: http://localhost:8000/api/health

## Deploy Options

### Render (Free tier)
- Create a new Web Service from GitHub repo path `ai-chat-backend/`.
- Build Command: `pip install -r requirements.txt`
- Start Command: `uvicorn main:app --host 0.0.0.0 --port $PORT`
- Add environment variables from `.env`.

### Railway
- Create a new project → Deploy from repo (root path `ai-chat-backend/`).
- Set service to run `uvicorn main:app --host 0.0.0.0 --port $PORT`.
- Add env vars.

### Heroku
- Ensure `Procfile` exists (provided).
- Deploy using Git and set config vars in Heroku Dashboard.

