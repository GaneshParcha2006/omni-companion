from datetime import datetime
from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey, UniqueConstraint
from sqlalchemy.orm import declarative_base
from pgvector.sqlalchemy import Vector

Base = declarative_base()

class User(Base):
    __tablename__ = "users"
    
    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(50), unique=True, nullable=False)
    last_active_at = Column(DateTime, default=datetime.utcnow)

class CompanionState(Base):
    __tablename__ = "companion_state"
    
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    persona_id = Column(String(20), nullable=False)
    mood = Column(String(50), default="warm")
    affinity_score = Column(Integer, default=50)
    
    __table_args__ = (
        UniqueConstraint("user_id", "persona_id", name="uq_user_persona"),
    )

class Message(Base):
    __tablename__ = "messages"
    
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    persona_id = Column(String(20), nullable=False)
    role = Column(String(20), nullable=False)
    content = Column(Text, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

class Memory(Base):
    __tablename__ = "memories"
    
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    persona_id = Column(String(20), nullable=True)   
    fact_text = Column(Text, nullable=False)
    embedding = Column(Vector(768))
    created_at = Column(DateTime, default=datetime.utcnow)