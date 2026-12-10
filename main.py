import os
import hmac
import json
import base64
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import FastAPI, Depends, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel
from sqlalchemy.orm import Session

from database import init_db, get_db, User, ChatSession, Message, Memory
from llm_pipeline import (
    get_embedding,
    generate_companion_turn,
    generate_proactive_checkin,
    generate_tts_base64,
)

app = FastAPI(title="OmniCompanion API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

TOKEN_SECRET = os.getenv(
    "JWT_SECRET", os.getenv("GEMINI_API_KEY", "omnicompanion-secret-key")
).encode("utf-8")


@app.on_event("startup")
def on_startup():
    init_db()


@app.get("/")
def root_status():
    return {"status": "ok", "service": "OmniCompanion API"}


@app.get("/health")
def health_check():
    return {"status": "ok"}


def _hash_password(password: str, salt: Optional[str] = None) -> str:
    salt_hex = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt_hex.encode("utf-8"),
        100_000,
    )
    return f"{salt_hex}${dk.hex()}"


def _verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt_hex, _ = stored_hash.split("$", 1)
        return secrets.compare_digest(_hash_password(password, salt_hex), stored_hash)
    except Exception:
        return False


def _create_access_token(user_id: int, username: str, persona_id: str) -> str:
    payload = {
        "uid": user_id,
        "usr": username,
        "per": persona_id,
        "exp": int((datetime.now(timezone.utc) + timedelta(days=30)).timestamp()),
    }
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    b64_payload = base64.urlsafe_b64encode(raw).decode("utf-8").rstrip("=")
    sig = hmac.new(TOKEN_SECRET, b64_payload.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{b64_payload}.{sig}"


def _verify_access_token(token: str) -> Optional[dict]:
    try:
        b64_payload, sig = token.split(".", 1)
        expected_sig = hmac.new(
            TOKEN_SECRET, b64_payload.encode("utf-8"), hashlib.sha256
        ).hexdigest()
        if not hmac.compare_digest(sig, expected_sig):
            return None
        padded = b64_payload + "=" * (-len(b64_payload) % 4)
        payload = json.loads(
            base64.urlsafe_b64decode(padded.encode("utf-8")).decode("utf-8")
        )
        if payload.get("exp", 0) < int(datetime.now(timezone.utc).timestamp()):
            return None
        return payload
    except Exception:
        return None


def get_optional_user(
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> Optional[User]:
    if not authorization or not authorization.startswith("Bearer "):
        return None
    token = authorization.split(" ", 1)[1].strip()
    if not token or token in ("undefined", "null"):
        return None
    payload = _verify_access_token(token)
    if not payload:
        raise HTTPException(
            status_code=401, detail="Session expired. Please log in again."
        )
    user = db.query(User).filter(User.id == payload["uid"]).first()
    if not user:
        raise HTTPException(status_code=401, detail="User account not found.")
    return user


def get_authenticated_user(
    user: Optional[User] = Depends(get_optional_user),
) -> User:
    if not user:
        raise HTTPException(
            status_code=401, detail="Missing or invalid authentication token."
        )
    return user


class SignupRequest(BaseModel):
    username: str
    password: str
    persona_id: str = "girlfriend"


class LoginRequest(BaseModel):
    username: str
    password: str


class ChatRequest(BaseModel):
    user_id: Optional[int] = None
    persona_id: str
    message: str = ""
    session_id: Optional[int] = None
    image_data: Optional[str] = None
    youtube_url: Optional[str] = None
    reference_text: Optional[str] = None
    voice_enabled: bool = False
    memory_scope: str = "thread"


class TTSRequest(BaseModel):
    persona_id: str
    text: str


@app.post("/auth/signup")
def signup(req: SignupRequest, db: Session = Depends(get_db)):
    clean_user = req.username.strip()
    if len(clean_user) < 2 or len(req.password) < 4:
        raise HTTPException(
            status_code=400,
            detail="Username must be at least 2 characters and password at least 4 characters.",
        )

    existing = db.query(User).filter(User.username.ilike(clean_user)).first()
    if existing:
        raise HTTPException(status_code=400, detail="Username is already taken.")

    chosen_persona = (
        req.persona_id.lower()
        if req.persona_id.lower() in ("girlfriend", "boyfriend")
        else "girlfriend"
    )

    user = User(
        username=clean_user,
        password_hash=_hash_password(req.password),
        preferred_persona=chosen_persona,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    locked_persona = (user.preferred_persona or "girlfriend").lower()
    token = _create_access_token(user.id, user.username, locked_persona)
    return {
        "user_id": user.id,
        "username": user.username,
        "persona_id": locked_persona,
        "token": token,
    }


@app.post("/auth/login")
def login(req: LoginRequest, db: Session = Depends(get_db)):
    clean_user = req.username.strip()
    user = db.query(User).filter(User.username.ilike(clean_user)).first()
    if not user or not _verify_password(req.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid username or password.")

    locked_persona = (user.preferred_persona or "girlfriend").lower()
    token = _create_access_token(user.id, user.username, locked_persona)
    return {
        "user_id": user.id,
        "username": user.username,
        "persona_id": locked_persona,
        "token": token,
    }


@app.get("/sessions/{user_id}/{persona_id}")
def list_sessions(
    user_id: int,
    persona_id: str,
    current_user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    user = current_user or db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="User not found.")

    locked_persona = (user.preferred_persona or "girlfriend").lower()
    rows = (
        db.query(ChatSession)
        .filter(
            ChatSession.user_id == user.id,
            ChatSession.persona_id == locked_persona,
        )
        .order_by(ChatSession.id.desc())
        .all()
    )
    return [
        {
            "id": s.id,
            "title": s.title,
            "mood": s.mood,
            "affinity_score": s.affinity_score,
            "follow_up_topic": s.follow_up_topic,
            "follow_up_at": s.follow_up_at.isoformat() if s.follow_up_at else None,
        }
        for s in rows
    ]


@app.get("/session/{session_id}")
def get_session(
    session_id: int,
    memory_scope: str = "thread",
    voice_enabled: bool = False,
    current_user: User = Depends(get_authenticated_user),
    db: Session = Depends(get_db),
):
    session = (
        db.query(ChatSession)
        .filter(ChatSession.id == session_id, ChatSession.user_id == current_user.id)
        .first()
    )
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    now_utc = datetime.now(timezone.utc)
    if session.follow_up_topic and session.follow_up_at:
        due_time = (
            session.follow_up_at.replace(tzinfo=timezone.utc)
            if session.follow_up_at.tzinfo is None
            else session.follow_up_at
        )
        if now_utc >= due_time:
            checkin_text = generate_proactive_checkin(
                persona_id=session.persona_id,
                topic=session.follow_up_topic,
                mood=session.mood or "warm",
            )
            db.add(
                Message(
                    session_id=session.id,
                    user_id=current_user.id,
                    persona_id=session.persona_id,
                    role="assistant",
                    content=checkin_text,
                )
            )
            session.follow_up_topic = None
            session.follow_up_at = None
            db.commit()

    msgs = (
        db.query(Message)
        .filter(Message.session_id == session.id)
        .order_by(Message.id.asc())
        .all()
    )

    mem_query = db.query(Memory).filter(
        Memory.user_id == current_user.id,
        Memory.persona_id == session.persona_id,
    )
    if memory_scope == "thread":
        mem_query = mem_query.filter(Memory.session_id == session.id)
    mem_rows = mem_query.order_by(Memory.id.desc()).limit(30).all()

    return {
        "id": session.id,
        "title": session.title,
        "mood": session.mood,
        "affinity_score": session.affinity_score,
        "follow_up_topic": session.follow_up_topic,
        "follow_up_at": session.follow_up_at.isoformat() if session.follow_up_at else None,
        "messages": [
            {
                "role": m.role,
                "content": m.content,
                "image": m.image_data,
                "youtube": m.youtube_url,
                "reference": m.reference_text,
            }
            for m in msgs
        ],
        "memories": [
            {
                "id": mem.id,
                "fact_text": mem.fact_text,
                "session_id": mem.session_id,
            }
            for mem in mem_rows
        ],
    }


@app.post("/session/{session_id}/checkin-now")
def trigger_checkin_now(
    session_id: int,
    voice_enabled: bool = False,
    current_user: User = Depends(get_authenticated_user),
    db: Session = Depends(get_db),
):
    session = (
        db.query(ChatSession)
        .filter(ChatSession.id == session_id, ChatSession.user_id == current_user.id)
        .first()
    )
    if not session or not session.follow_up_topic:
        raise HTTPException(status_code=404, detail="No scheduled check-in found")

    reply_text = generate_proactive_checkin(
        persona_id=session.persona_id,
        topic=session.follow_up_topic,
        mood=session.mood or "warm",
    )
    db.add(
        Message(
            session_id=session.id,
            user_id=current_user.id,
            persona_id=session.persona_id,
            role="assistant",
            content=reply_text,
        )
    )
    session.follow_up_topic = None
    session.follow_up_at = None
    db.commit()

    return {"reply": reply_text}


@app.delete("/sessions/{session_id}")
def delete_session(
    session_id: int,
    current_user: User = Depends(get_authenticated_user),
    db: Session = Depends(get_db),
):
    session = (
        db.query(ChatSession)
        .filter(ChatSession.id == session_id, ChatSession.user_id == current_user.id)
        .first()
    )
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    db.query(Memory).filter(Memory.session_id == session_id).delete()
    db.query(Message).filter(Message.session_id == session_id).delete()
    db.delete(session)
    db.commit()
    return {"deleted": True}


@app.delete("/memories/{memory_id}")
def delete_memory(
    memory_id: int,
    current_user: User = Depends(get_authenticated_user),
    db: Session = Depends(get_db),
):
    mem = (
        db.query(Memory)
        .filter(Memory.id == memory_id, Memory.user_id == current_user.id)
        .first()
    )
    if mem:
        db.delete(mem)
        db.commit()
    return {"deleted": True}


@app.post("/tts")
async def synthesize_tts(
    req: TTSRequest,
    current_user: Optional[User] = Depends(get_optional_user),
):
    locked_persona = (
        (current_user.preferred_persona or req.persona_id or "girlfriend").lower()
        if current_user
        else (req.persona_id or "girlfriend").lower()
    )
    audio_data = await generate_tts_base64(req.text, locked_persona)
    return {"audio_data": audio_data}


@app.post("/chat")
async def chat(
    req: ChatRequest,
    current_user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    user = current_user or (
        db.query(User).filter(User.id == req.user_id).first() if req.user_id else None
    )
    if not user:
        raise HTTPException(status_code=401, detail="Please log in to chat.")

    locked_persona = (user.preferred_persona or "girlfriend").lower()

    if req.session_id:
        session = (
            db.query(ChatSession)
            .filter(
                ChatSession.id == req.session_id,
                ChatSession.user_id == user.id,
            )
            .first()
        )
        if not session:
            raise HTTPException(status_code=404, detail="Chat session not found")
    else:
        initial_title = (
            (req.message or "").strip()[:38]
            or ("Shared image" if req.image_data else "")
            or ("Shared YouTube video" if req.youtube_url else "")
            or "New conversation"
        )
        session = ChatSession(
            user_id=user.id,
            persona_id=locked_persona,
            title=initial_title,
            mood="warm",
            affinity_score=50,
        )
        db.add(session)
        db.commit()
        db.refresh(session)

    user_msg = Message(
        session_id=session.id,
        user_id=user.id,
        persona_id=locked_persona,
        role="user",
        content=req.message,
        image_data=req.image_data,
        youtube_url=req.youtube_url,
        reference_text=req.reference_text,
    )
    db.add(user_msg)
    db.commit()

    recent_rows = (
        db.query(Message)
        .filter(Message.session_id == session.id)
        .order_by(Message.id.desc())
        .limit(9)
        .all()
    )
    recent_messages = [
        {"role": m.role, "content": m.content}
        for m in reversed(recent_rows[1:])
    ]

    mem_query = db.query(Memory).filter(
        Memory.user_id == user.id,
        Memory.persona_id == locked_persona,
    )
    if req.memory_scope == "thread":
        mem_query = mem_query.filter(Memory.session_id == session.id)

    # Skip network embedding call when there are no saved memories yet
    recalled_facts = []
    if mem_query.first() is not None:
        query_embedding = await run_in_threadpool(
            get_embedding, req.message or req.reference_text or "hello"
        )
        recalled_rows = (
            mem_query.order_by(Memory.embedding.cosine_distance(query_embedding))
            .limit(5)
            .all()
        )
        recalled_facts = [m.fact_text for m in recalled_rows]

    turn = await run_in_threadpool(
        generate_companion_turn,
        persona_id=locked_persona,
        user_message=req.message,
        current_mood=session.mood or "warm",
        affinity_score=session.affinity_score or 50,
        recent_messages=recent_messages,
        relevant_memories=recalled_facts,
        memory_scope=req.memory_scope,
        image_data_url=req.image_data,
        youtube_url=req.youtube_url,
        reference_text=req.reference_text,
    )

    session.mood = turn.new_mood or session.mood
    new_score = (session.affinity_score or 50) + max(-3, min(4, turn.affinity_delta))
    session.affinity_score = max(0, min(100, new_score))

    follow_up_iso = (
        session.follow_up_at.replace(tzinfo=timezone.utc).isoformat()
        if session.follow_up_at and session.follow_up_at.tzinfo is None
        else (session.follow_up_at.isoformat() if session.follow_up_at else None)
    )
    if turn.follow_up_topic and turn.follow_up_minutes:
        mins = max(1, min(1440, turn.follow_up_minutes))
        due = datetime.now(timezone.utc) + timedelta(minutes=mins)
        session.follow_up_topic = turn.follow_up_topic
        session.follow_up_at = due
        follow_up_iso = due.isoformat()

    saved_memory_payload = None
    if turn.extracted_fact and turn.extracted_fact.strip():
        clean_fact = turn.extracted_fact.strip()
        fact_emb = await run_in_threadpool(get_embedding, clean_fact)
        new_mem = Memory(
            user_id=user.id,
            persona_id=locked_persona,
            session_id=session.id,
            fact_text=clean_fact,
            embedding=fact_emb,
        )
        db.add(new_mem)
        db.flush()
        saved_memory_payload = {
            "id": new_mem.id,
            "fact_text": new_mem.fact_text,
            "session_id": new_mem.session_id,
        }

    assistant_msg = Message(
        session_id=session.id,
        user_id=user.id,
        persona_id=locked_persona,
        role="assistant",
        content=turn.reply,
    )
    db.add(assistant_msg)
    db.commit()

    audio_data = None
    if req.voice_enabled:
        audio_data = await generate_tts_base64(turn.reply, locked_persona)

    return {
        "session_id": session.id,
        "title": session.title,
        "reply": turn.reply,
        "mood": session.mood,
        "affinity_score": session.affinity_score,
        "recalled_memories": recalled_facts,
        "saved_memory": saved_memory_payload,
        "follow_up_topic": session.follow_up_topic,
        "follow_up_at": follow_up_iso,
        "audio_data": audio_data,
    }