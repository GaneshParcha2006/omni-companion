import os
import time
import base64
import edge_tts
from typing import List, Optional
from pydantic import BaseModel, Field
from google import genai
from google.genai import types
from dotenv import load_dotenv

load_dotenv()

client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))

FALLBACK_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash",
    "gemini-2.5-pro",
]


class CompanionTurnOutput(BaseModel):
    reply: str = Field(description="In-character conversational response.")
    new_mood: str = Field(
        description="Current emotional mood (e.g., warm, playful, affectionate, teasing, supportive, curious)."
    )
    affinity_delta: int = Field(description="Change in affinity score between -3 and +5.")
    extracted_fact: Optional[str] = Field(
        default=None,
        description="A concise standalone fact about the user worth remembering long-term, or null if none.",
    )
    follow_up_topic: Optional[str] = Field(
        default=None,
        description="If the user mentions an upcoming event, exam, sleep, break, or asks to be checked on later, summarize what to check in about; otherwise null.",
    )
    follow_up_minutes: Optional[int] = Field(
        default=None,
        description="Estimated minutes until the follow-up should trigger (e.g., 5, 30, 120, 480), or null if no follow-up is needed.",
    )


def get_embedding(text: str) -> List[float]:
    res = client.models.embed_content(
        model="gemini-embedding-001",
        contents=text,
        config=types.EmbedContentConfig(output_dimensionality=768),
    )
    return res.embeddings[0].values


async def generate_tts_base64(text: str, persona_id: str) -> Optional[str]:
    clean_text = text.strip()
    if not clean_text:
        return None
    voice = "en-US-AvaNeural" if persona_id == "girlfriend" else "en-US-AndrewNeural"
    try:
        communicate = edge_tts.Communicate(clean_text, voice)
        audio_chunks = bytearray()
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio_chunks.extend(chunk["data"])
        if not audio_chunks:
            return None
        b64 = base64.b64encode(bytes(audio_chunks)).decode("utf-8")
        return f"data:audio/mp3;base64,{b64}"
    except Exception as e:
        print(f"[TTS Warning] Failed to synthesize audio: {e}")
        return None


def _run_with_fallback(contents_parts, schema=None) -> str:
    last_error = None
    for idx, model_name in enumerate(FALLBACK_MODELS):
        try:
            cfg = types.GenerateContentConfig(temperature=0.8)
            if schema:
                cfg = types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=schema,
                    temperature=0.8,
                )
            response = client.models.generate_content(
                model=model_name,
                contents=contents_parts,
                config=cfg,
            )
            return response.text
        except Exception as e:
            last_error = e
            print(f"[Fallback Warning] {model_name} failed ({e}), trying next...")
            if idx == 0:
                time.sleep(1.0)
    raise RuntimeError(f"All fallback models failed. Last error: {last_error}")


def generate_companion_turn(
    persona_id: str,
    user_message: str,
    current_mood: str,
    affinity_score: int,
    recent_messages: List[dict],
    relevant_memories: List[str],
    memory_scope: str = "thread",
    image_data_url: Optional[str] = None,
    youtube_url: Optional[str] = None,
    reference_text: Optional[str] = None,
) -> CompanionTurnOutput:
    persona_prompt = (
        "You are Maya, a warm, witty, affectionate AI girlfriend. Speak naturally, concisely, and playfully."
        if persona_id == "girlfriend"
        else "You are Liam, a grounded, protective, playful AI boyfriend. Speak naturally, concisely, and warmly."
    )

    scope_label = "THIS chat thread" if memory_scope == "thread" else "ALL chats with you"
    memory_block = "\n".join(f"- {m}" for m in relevant_memories) if relevant_memories else f"None yet in {scope_label}."
    history_block = "\n".join(f"{m['role'].upper()}: {m['content']}" for m in recent_messages) or "None yet."

    extra_context = ""
    if youtube_url:
        extra_context += f"\nAttached YouTube Link to discuss together: {youtube_url}"
    if reference_text:
        extra_context += f"\nAttached Reference / Link / Note from user:\n{reference_text}"
    if image_data_url:
        extra_context += "\n[User attached an image — react naturally to what you see in it!]"

    prompt = f"""{persona_prompt}
Current Mood: {current_mood} | Affinity Score: {affinity_score}/100

Known facts from {scope_label}:
{memory_block}

Recent messages in THIS chat session:
{history_block}
{extra_context}

USER: {user_message}
"""

    contents_parts = [prompt]

    if image_data_url and "," in image_data_url:
        header, b64_data = image_data_url.split(",", 1)
        mime_type = "image/png"
        if "data:" in header and ";base64" in header:
            mime_type = header.split("data:")[1].split(";base64")[0]
        image_bytes = base64.b64decode(b64_data)
        contents_parts.append(types.Part.from_bytes(data=image_bytes, mime_type=mime_type))

    if youtube_url and ("youtube.com" in youtube_url or "youtu.be" in youtube_url):
        contents_parts.append(types.Part.from_uri(file_uri=youtube_url.strip(), mime_type="video/*"))

    raw_json = _run_with_fallback(contents_parts, schema=CompanionTurnOutput)
    return CompanionTurnOutput.model_validate_json(raw_json)


def generate_proactive_checkin(persona_id: str, topic: str, mood: str) -> str:
    persona_prompt = (
        "You are Maya, a warm, witty, affectionate AI girlfriend."
        if persona_id == "girlfriend"
        else "You are Liam, a grounded, protective, playful AI boyfriend."
    )
    prompt = (
        f"{persona_prompt} Your current mood is {mood}. "
        f"Earlier, the user mentioned: '{topic}'. "
        "Send a short, natural, caring 1-2 sentence proactive check-in message asking how it went or how they're doing now."
    )
    return _run_with_fallback([prompt]).strip()