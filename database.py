import os
from datetime import datetime
from sqlalchemy import create_engine, Column, Integer, String, Text, DateTime, ForeignKey, text
from sqlalchemy.orm import declarative_base, sessionmaker
from pgvector.sqlalchemy import Vector
from dotenv import load_dotenv

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL")

engine = create_engine(DATABASE_URL, pool_pre_ping=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(50), unique=True, index=True)
    password_hash = Column(String(256), nullable=True)
    preferred_persona = Column(String(20), default="girlfriend")
    created_at = Column(DateTime, default=datetime.utcnow)


class ChatSession(Base):
    __tablename__ = "chat_sessions"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True)
    persona_id = Column(String(20), index=True)
    title = Column(String(120), default="New chat")
    mood = Column(String(50), default="warm")
    affinity_score = Column(Integer, default=50)
    follow_up_topic = Column(Text, nullable=True)
    follow_up_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class Message(Base):
    __tablename__ = "messages"
    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("chat_sessions.id", ondelete="CASCADE"), index=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True)
    persona_id = Column(String(20), index=True)
    role = Column(String(20))
    content = Column(Text)
    image_data = Column(Text, nullable=True)
    youtube_url = Column(Text, nullable=True)
    reference_text = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class Memory(Base):
    __tablename__ = "memories"
    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, ForeignKey("chat_sessions.id", ondelete="CASCADE"), index=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True)
    persona_id = Column(String(20), nullable=True)
    fact_text = Column(Text)
    embedding = Column(Vector(768))
    created_at = Column(DateTime, default=datetime.utcnow)


def init_db():
    with engine.begin() as conn:
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        conn.execute(text("ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT NOW()"))
        conn.execute(text("ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS password_hash VARCHAR(256)"))
        conn.execute(text("ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS preferred_persona VARCHAR(20) DEFAULT 'girlfriend'"))
        conn.execute(text("ALTER TABLE IF EXISTS chat_sessions ADD COLUMN IF NOT EXISTS follow_up_topic TEXT"))
        conn.execute(text("ALTER TABLE IF EXISTS chat_sessions ADD COLUMN IF NOT EXISTS follow_up_at TIMESTAMP"))
        conn.execute(text("ALTER TABLE IF EXISTS messages ADD COLUMN IF NOT EXISTS image_data TEXT"))
        conn.execute(text("ALTER TABLE IF EXISTS messages ADD COLUMN IF NOT EXISTS youtube_url TEXT"))
        conn.execute(text("ALTER TABLE IF EXISTS messages ADD COLUMN IF NOT EXISTS reference_text TEXT"))
    Base.metadata.create_all(bind=engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()