import hashlib
import hmac
import secrets
from datetime import datetime, timedelta
from typing import Optional
from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy.orm import Session

from database import init_db, get_db, User, ChatSession, Message, Memory
from llm_pipeline import (
    get_embedding,
    generate_companion_turn,
    generate_tts_base64,
    generate_proactive_checkin,
)

app = FastAPI(title="OmniCompanion API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup():
    init_db()


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000)
    return f"{salt}${dk.hex()}"


def verify_password(password: str, stored_hash: Optional[str]) -> bool:
    if not stored_hash or "$" not in stored_hash:
        return False
    salt, expected_hex = stored_hash.split("$", 1)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000)
    return hmac.compare_digest(dk.hex(), expected_hex)


class SignupRequest(BaseModel):
    username: str
    password: str
    persona_id: str


class LoginRequest(BaseModel):
    username: str
    password: str


class CreateSessionRequest(BaseModel):
    user_id: int
    persona_id: str


class TTSRequest(BaseModel):
    persona_id: str
    text: str


class ChatRequest(BaseModel):
    user_id: int
    persona_id: str
    message: str = ""
    session_id: Optional[int] = None
    image_data: Optional[str] = None
    youtube_url: Optional[str] = None
    reference_text: Optional[str] = None
    voice_enabled: bool = False
    memory_scope: str = "thread"


@app.post("/auth/signup")
def signup(req: SignupRequest, db: Session = Depends(get_db)):
    clean_user = req.username.strip().lower()
    if len(clean_user) < 2:
        raise HTTPException(status_code=400, detail="Username must be at least 2 characters.")
    if len(req.password) < 4:
        raise HTTPException(status_code=400, detail="Password must be at least 4 characters.")

    persona = req.persona_id.lower()
    if persona not in ("girlfriend", "boyfriend"):
        raise HTTPException(status_code=400, detail="Please choose either Girlfriend or Boyfriend.")

    existing = db.query(User).filter_by(username=clean_user).first()
    if existing:
        raise HTTPException(status_code=409, detail="Username already exists. Please log in!")

    user = User(
        username=clean_user,
        password_hash=hash_password(req.password),
        preferred_persona=persona,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    return {
        "user_id": user.id,
        "username": user.username,
        "persona_id": user.preferred_persona,
    }


@app.post("/auth/login")
def login(req: LoginRequest, db: Session = Depends(get_db)):
    clean_user = req.username.strip().lower()
    user = db.query(User).filter_by(username=clean_user).first()
    if not user or not verify_password(req.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid username or password.")

    locked_persona = user.preferred_persona if user.preferred_persona in ("girlfriend", "boyfriend") else "girlfriend"

    return {
        "user_id": user.id,
        "username": user.username,
        "persona_id": locked_persona,
    }


@app.post("/tts")
async def synthesize_voice(req: TTSRequest):
    audio_data = await generate_tts_base64(req.text, req.persona_id.lower())
    return {"audio_data": audio_data}


@app.get("/sessions/{user_id}/{persona_id}")
def list_sessions(user_id: int, persona_id: str, db: Session = Depends(get_db)):
    user = db.query(User).filter_by(id=user_id).first()
    locked_persona = user.preferred_persona if user and user.preferred_persona in ("girlfriend", "boyfriend") else persona_id.lower()

    sessions = (
        db.query(ChatSession)
        .filter_by(user_id=user_id, persona_id=locked_persona)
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
        for s in sessions
    ]


@app.post("/sessions")
def create_session(req: CreateSessionRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter_by(id=req.user_id).first()
    locked_persona = user.preferred_persona if user and user.preferred_persona in ("girlfriend", "boyfriend") else req.persona_id.lower()

    session = ChatSession(
        user_id=req.user_id,
        persona_id=locked_persona,
        title="New chat",
        mood="warm",
        affinity_score=50,
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return {
        "id": session.id,
        "title": session.title,
        "mood": session.mood,
        "affinity_score": session.affinity_score,
        "follow_up_topic": None,
        "follow_up_at": None,
    }


@app.delete("/sessions/{session_id}")
def delete_session(session_id: int, db: Session = Depends(get_db)):
    session = db.query(ChatSession).filter_by(id=session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    db.query(Memory).filter_by(session_id=session_id).delete()
    db.query(Message).filter_by(session_id=session_id).delete()
    db.delete(session)
    db.commit()
    return {"deleted": True, "session_id": session_id}


@app.delete("/memories/{memory_id}")
def delete_memory(memory_id: int, db: Session = Depends(get_db)):
    mem = db.query(Memory).filter_by(id=memory_id).first()
    if not mem:
        raise HTTPException(status_code=404, detail="Memory not found")
    db.delete(mem)
    db.commit()
    return {"deleted": True, "memory_id": memory_id}


def _fetch_memories_for_scope(db: Session, session: ChatSession, scope: str):
    q = db.query(Memory).filter_by(user_id=session.user_id, persona_id=session.persona_id)
    if scope != "global":
        q = q.filter_by(session_id=session.id)
    rows = q.order_by(Memory.id.desc()).limit(25).all()
    return [{"id": m.id, "fact_text": m.fact_text, "session_id": m.session_id} for m in rows]


@app.get("/session/{session_id}")
async def get_session_detail(
    session_id: int,
    memory_scope: str = "thread",
    voice_enabled: bool = False,
    db: Session = Depends(get_db),
):
    session = db.query(ChatSession).filter_by(id=session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    proactive_audio = None
    if session.follow_up_topic and session.follow_up_at and session.follow_up_at <= datetime.utcnow():
        checkin_text = generate_proactive_checkin(
            persona_id=session.persona_id,
            topic=session.follow_up_topic,
            mood=session.mood,
        )
        db.add(
            Message(
                session_id=session.id,
                user_id=session.user_id,
                persona_id=session.persona_id,
                role="assistant",
                content=checkin_text,
            )
        )
        session.follow_up_topic = None
        session.follow_up_at = None
        db.commit()
        if voice_enabled:
            proactive_audio = await generate_tts_base64(checkin_text, session.persona_id)

    messages = (
        db.query(Message)
        .filter_by(session_id=session_id)
        .order_by(Message.id.asc())
        .all()
    )
    memories = _fetch_memories_for_scope(db, session, memory_scope)

    formatted_msgs = []
    for idx, m in enumerate(messages):
        item = {
            "role": m.role,
            "content": m.content,
            "image": m.image_data,
            "youtube": m.youtube_url,
            "reference": m.reference_text,
        }
        if idx == len(messages) - 1 and proactive_audio:
            item["audio"] = proactive_audio
        formatted_msgs.append(item)

    return {
        "id": session.id,
        "title": session.title,
        "mood": session.mood,
        "affinity_score": session.affinity_score,
        "follow_up_topic": session.follow_up_topic,
        "follow_up_at": session.follow_up_at.isoformat() if session.follow_up_at else None,
        "messages": formatted_msgs,
        "memories": memories,
    }


@app.post("/session/{session_id}/checkin-now")
async def trigger_checkin_now(
    session_id: int,
    voice_enabled: bool = False,
    db: Session = Depends(get_db),
):
    session = db.query(ChatSession).filter_by(id=session_id).first()
    if not session or not session.follow_up_topic:
        raise HTTPException(status_code=404, detail="No pending check-in for this session")

    checkin_text = generate_proactive_checkin(
        persona_id=session.persona_id,
        topic=session.follow_up_topic,
        mood=session.mood,
    )
    db.add(
        Message(
            session_id=session.id,
            user_id=session.user_id,
            persona_id=session.persona_id,
            role="assistant",
            content=checkin_text,
        )
    )
    session.follow_up_topic = None
    session.follow_up_at = None
    db.commit()

    audio_data = await generate_tts_base64(checkin_text, session.persona_id) if voice_enabled else None
    return {"reply": checkin_text, "audio_data": audio_data}


@app.post("/chat")
async def chat(req: ChatRequest, db: Session = Depends(get_db)):
    user_id = req.user_id
    user = db.query(User).filter_by(id=user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Enforce the user's permanently chosen companion
    persona_id = user.preferred_persona if user.preferred_persona in ("girlfriend", "boyfriend") else "girlfriend"

    display_text = req.message.strip() or (
        "Check out this YouTube video!" if req.youtube_url else
        "Look at this image!" if req.image_data else
        "Take a look at this reference!"
    )

    session = None
    if req.session_id:
        session = db.query(ChatSession).filter_by(id=req.session_id, user_id=user_id, persona_id=persona_id).first()

    if not session:
        clean_title = display_text[:36] + ("..." if len(display_text) > 36 else "")
        session = ChatSession(
            user_id=user_id,
            persona_id=persona_id,
            title=clean_title or "New chat",
            mood="warm",
            affinity_score=50,
        )
        db.add(session)
        db.commit()
        db.refresh(session)
    elif session.title == "New chat":
        session.title = display_text[:36] + ("..." if len(display_text) > 36 else "")

    mem_query = db.query(Memory).filter_by(user_id=user_id, persona_id=persona_id)
    if req.memory_scope != "global":
        mem_query = mem_query.filter_by(session_id=session.id)

    if mem_query.first():
        query_vec = get_embedding(display_text)
        similar_memories = (
            mem_query.order_by(Memory.embedding.cosine_distance(query_vec))
            .limit(4)
            .all()
        )
        recalled_facts = [m.fact_text for m in similar_memories]
    else:
        recalled_facts = []

    recent_rows = (
        db.query(Message)
        .filter_by(session_id=session.id)
        .order_by(Message.id.desc())
        .limit(10)
        .all()
    )
    recent_messages = [{"role": r.role, "content": r.content} for r in reversed(recent_rows)]

    result = generate_companion_turn(
        persona_id=persona_id,
        user_message=display_text,
        current_mood=session.mood,
        affinity_score=session.affinity_score,
        recent_messages=recent_messages,
        relevant_memories=recalled_facts,
        memory_scope=req.memory_scope,
        image_data_url=req.image_data,
        youtube_url=req.youtube_url,
        reference_text=req.reference_text,
    )

    db.add(
        Message(
            session_id=session.id,
            user_id=user_id,
            persona_id=persona_id,
            role="user",
            content=display_text,
            image_data=req.image_data,
            youtube_url=req.youtube_url,
            reference_text=req.reference_text,
        )
    )
    db.add(
        Message(
            session_id=session.id,
            user_id=user_id,
            persona_id=persona_id,
            role="assistant",
            content=result.reply,
        )
    )

    session.mood = result.new_mood
    session.affinity_score = max(0, min(100, session.affinity_score + result.affinity_delta))

    if result.follow_up_topic and result.follow_up_minutes:
        mins = max(1, min(1440, result.follow_up_minutes))
        session.follow_up_topic = result.follow_up_topic
        session.follow_up_at = datetime.utcnow() + timedelta(minutes=mins)

    saved_memory = None
    if result.extracted_fact:
        fact_vec = get_embedding(result.extracted_fact)
        new_mem = Memory(
            session_id=session.id,
            user_id=user_id,
            persona_id=persona_id,
            fact_text=result.extracted_fact,
            embedding=fact_vec,
        )
        db.add(new_mem)
        db.flush()
        saved_memory = {
            "id": new_mem.id,
            "fact_text": new_mem.fact_text,
            "session_id": new_mem.session_id,
        }

    db.commit()

    audio_data = None
    if req.voice_enabled:
        audio_data = await generate_tts_base64(result.reply, persona_id)

    return {
        "session_id": session.id,
        "title": session.title,
        "reply": result.reply,
        "mood": session.mood,
        "affinity_score": session.affinity_score,
        "recalled_memories": recalled_facts,
        "saved_memory": saved_memory,
        "audio_data": audio_data,
        "follow_up_topic": session.follow_up_topic,
        "follow_up_at": session.follow_up_at.isoformat() if session.follow_up_at else None,
    }