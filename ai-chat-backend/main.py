import os
from typing import List, Optional
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import httpx

# Environment
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY")
OPENROUTER_BASE = os.getenv("OPENROUTER_BASE", "https://openrouter.ai/api/v1")
DEFAULT_MODEL = os.getenv("OPENROUTER_MODEL", "openai/gpt-3.5-turbo")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

app = FastAPI(title="AI Chat Backend", version="1.0.0")

# CORS (adjust origins as needed for your frontend domain)
origins = os.getenv("CORS_ORIGINS", "*").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatMessage(BaseModel):
    role: str
    content: str

class ChatRequest(BaseModel):
    messages: List[ChatMessage]

class ChatResponse(BaseModel):
    reply: str


@app.get("/api/health")
async def health():
    return {"ok": True}


async def call_openrouter(messages: List[ChatMessage]) -> str:
    if not OPENROUTER_API_KEY:
        raise HTTPException(status_code=503, detail="OpenRouter key missing")
    url = f"{OPENROUTER_BASE}/chat/completions"
    headers = {
        "Authorization": f"Bearer {OPENROUTER_API_KEY}",
        "Content-Type": "application/json",
        "HTTP-Referer": os.getenv("OPENROUTER_SITE_URL", "http://localhost"),
        "X-Title": os.getenv("OPENROUTER_APP_NAME", "AI Chat App"),
    }
    payload = {
        "model": DEFAULT_MODEL,
        "messages": [m.dict() for m in messages],
    }
    async with httpx.AsyncClient(timeout=60) as client:
        r = await client.post(url, headers=headers, json=payload)
        if r.status_code >= 400:
            raise HTTPException(status_code=503, detail="AI upstream error")
        data = r.json()
        try:
            return data["choices"][0]["message"]["content"]
        except Exception:
            raise HTTPException(status_code=503, detail="AI response malformed")


@app.post("/api/chat", response_model=ChatResponse)
async def chat(req: ChatRequest):
    # Guard inputs
    msgs = req.messages or []
    if not msgs:
        raise HTTPException(status_code=400, detail="No messages provided")

    # Prefer OpenRouter
    if OPENROUTER_API_KEY:
        try:
            reply = await call_openrouter(msgs)
            return ChatResponse(reply=reply)
        except HTTPException as he:
            # Will fall through to Gemini if configured; otherwise friendly message
            if not GEMINI_API_KEY:
                raise HTTPException(status_code=503, detail="The assistant is currently unavailable, please try again later.")
        except Exception:
            if not GEMINI_API_KEY:
                raise HTTPException(status_code=503, detail="The assistant is currently unavailable, please try again later.")

    # Optional Gemini fallback (requires google-generativeai)
    if GEMINI_API_KEY:
        try:
            import google.generativeai as genai
            genai.configure(api_key=GEMINI_API_KEY)
            model = genai.GenerativeModel("gemini-1.5-flash")
            # Build a simple concatenated prompt
            history = []
            for m in msgs[-10:]:
                role = m.role.capitalize()
                history.append(f"{role}: {m.content}")
            prompt = "\n".join(history)
            res = model.generate_content(prompt)
            text = getattr(res, "text", None) or ""
            if not text and getattr(res, "candidates", None):
                text = res.candidates[0].content.parts[0].text
            if not text:
                raise HTTPException(status_code=503, detail="Empty response from AI")
            return ChatResponse(reply=text)
        except Exception:
            raise HTTPException(status_code=503, detail="The assistant is currently unavailable, please try again later.")

    # If no providers configured
    raise HTTPException(status_code=503, detail="The assistant is currently unavailable, please try again later.")


# Run: uvicorn main:app --host 0.0.0.0 --port 8000
