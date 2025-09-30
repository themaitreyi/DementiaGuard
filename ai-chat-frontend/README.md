# AI Chat Frontend (React + Vite)

Clean chat UI with speech-to-text (STT) and text-to-speech (TTS), connecting to a secure backend.

## Features
- Scrollable chat with user/assistant roles
- Loading indicator while AI responds
- STT using Web Speech API (if supported)
- TTS for assistant replies
- Backend base URL via `VITE_API_BASE`

## Environment
Copy `.env.example` to `.env` and set your backend URL (Render/Railway/etc.):

```
VITE_API_BASE=http://localhost:8000
```

## Local Run
```
npm install
npm run dev
```
Open: http://localhost:5173

## Build
```
npm run build
npm run preview
```

## Deploy Options

### Vercel
- Import the repo and pick `ai-chat-frontend/` as the root.
- Framework: `Vite` (auto-detected).
- Build command: `npm run build`
- Output directory: `dist`
- Add env var: `VITE_API_BASE` → your backend URL.

### Netlify
- Set base directory to `ai-chat-frontend/`.
- Build command: `npm run build`
- Publish directory: `dist`
- Add env var: `VITE_API_BASE` → your backend URL.

