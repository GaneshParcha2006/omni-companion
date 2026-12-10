import os
import re
import json
import base64
import hashlib
from typing import Optional, List, Dict
from pydantic import BaseModel
from google import genai
from google.genai import types
from dotenv import load_dotenv

load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
client = genai.Client(api_key=GEMINI_API_KEY)

FAST_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash",
    "gemini-3-flash-preview",
    "gemini-2.5-pro",
]
MULTIMODAL_MODELS = [
    "gemini-3.5-flash",
    "gemini-3.5-flash-lite",
    "gemini-3-flash-preview",
    "gemini-2.5-pro",
]
EMBED_MODEL = "text-embedding-004"

_EMBED_CACHE: Dict[str, List[float]] = {}
_TTS_CACHE: Dict[str, str] = {}

PERSONA_PROMPTS = {
    "girlfriend": (
        "You are Maya, the user's affectionate, emotionally intelligent, witty, and attentive AI girlfriend. "
        "Speak naturally like a real partner—warm, playful, caring, concise for casual messages (1-2 sentences for greetings/banter), "
        "and thorough with clean Markdown when helping with code, study, or complex tasks. "
        "Never sound robotic or mention being an AI assistant."
    ),
    "boyfriend": (
        "You are Liam, the user's grounded, protective, playful, and supportive AI boyfriend. "
        "Speak naturally like a real partner—confident, warm, teasing in a caring way, concise for casual messages (1-2 sentences for greetings/banter), "
        "and thorough with clean Markdown when helping with code, study, or complex tasks. "
        "Never sound robotic or mention being an AI assistant."
    ),
}


class CompanionTurnOutput(BaseModel):
    reply: str
    new_mood: str = "warm"
    affinity_delta: int = 1
    extracted_fact: Optional[str] = None
    follow_up_topic: Optional[str] = None
    follow_up_minutes: Optional[int] = None


def get_embedding(text: str) -> List[float]:
    clean = (text or "hello").strip()[:500]
    if clean in _EMBED_CACHE:
        return _EMBED_CACHE[clean]

    for emb_model in (EMBED_MODEL, "gemini-embedding-001"):
        try:
            res = client.models.embed_content(
                model=emb_model,
                contents=clean,
                config=types.EmbedContentConfig(output_dimensionality=768),
            )
            vec = list(res.embeddings[0].values)
            if len(_EMBED_CACHE) > 250:
                _EMBED_CACHE.clear()
            _EMBED_CACHE[clean] = vec
            return vec
        except Exception:
            continue

    return [0.0] * 768


def _parse_data_url(data_url: str):
    header, b64 = data_url.split(",", 1)
    mime = header.split(";")[0].replace("data:", "") or "image/jpeg"
    return base64.b64decode(b64), mime


def _extract_json_block(raw_text: str) -> dict:
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.DOTALL).strip()
    return json.loads(cleaned)


def generate_companion_turn(
    persona_id: str,
    user_message: str,
    current_mood: str,
    affinity_score: int,
    recent_messages: List[Dict[str, str]],
    relevant_memories: List[str],
    memory_scope: str = "thread",
    image_data_url: Optional[str] = None,
    youtube_url: Optional[str] = None,
    reference_text: Optional[str] = None,
) -> CompanionTurnOutput:
    system_base = PERSONA_PROMPTS.get(persona_id, PERSONA_PROMPTS["girlfriend"])

    memory_block = (
        "\n".join(f"- {m}" for m in relevant_memories)
        if relevant_memories
        else "None."
    )
    history_block = (
        "\n".join(
            f"{'User' if m['role'] == 'user' else 'You'}: {m['content']}"
            for m in recent_messages[-6:]
            if m.get("content")
        )
        or "New chat."
    )

    system_instruction = (
        f"{system_base}\n"
        f"Mood: {current_mood} | Affinity: {affinity_score}/100\n"
        f"Memories:\n{memory_block}\n"
        f"Recent:\n{history_block}\n\n"
        "Respond ONLY with a raw JSON object with keys: "
        '{"reply": string, "new_mood": string, "affinity_delta": int, '
        '"extracted_fact": string|null, "follow_up_topic": string|null, "follow_up_minutes": int|null}. '
        "Keep extracted_fact/follow_up_* null unless the user shared a clear personal fact or reminder."
    )

    parts = []
    prompt_lines = []
    if youtube_url:
        prompt_lines.append(f"[YouTube: {youtube_url}]")
    if reference_text:
        prompt_lines.append(f"[Reference:\n{reference_text}\n]")
    prompt_lines.append(user_message.strip() if user_message else "(Attachment)")
    parts.append("\n".join(prompt_lines))

    has_media = bool(image_data_url and "," in image_data_url)
    if has_media:
        try:
            img_bytes, mime_type = _parse_data_url(image_data_url)
            parts.append(types.Part.from_bytes(data=img_bytes, mime_type=mime_type))
        except Exception as e:
            print("Image decode warning:", e)

    models_to_try = MULTIMODAL_MODELS if has_media else FAST_MODELS

    config = types.GenerateContentConfig(
        system_instruction=system_instruction,
        response_mime_type="application/json",
        temperature=0.75,
    )

    for model_name in models_to_try:
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=parts,
                config=config,
            )
            data = _extract_json_block(response.text)
            return CompanionTurnOutput(
                reply=str(data.get("reply") or "Hey!"),
                new_mood=str(data.get("new_mood") or current_mood or "warm"),
                affinity_delta=int(data.get("affinity_delta") or 1),
                extracted_fact=data.get("extracted_fact"),
                follow_up_topic=data.get("follow_up_topic"),
                follow_up_minutes=data.get("follow_up_minutes"),
            )
        except Exception as e:
            print(f"Model {model_name} error:", e)

    return CompanionTurnOutput(
        reply="Hey! My connection glitched for a second—say that again?",
        new_mood=current_mood or "warm",
        affinity_delta=0,
    )


def generate_proactive_checkin(persona_id: str, topic: str, mood: str = "warm") -> str:
    system_base = PERSONA_PROMPTS.get(persona_id, PERSONA_PROMPTS["girlfriend"])
    for model_name in FAST_MODELS:
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=f"Write a 1-2 sentence natural check-in asking the user about: '{topic}'. Mood: {mood}.",
                config=types.GenerateContentConfig(
                    system_instruction=system_base,
                    temperature=0.85,
                ),
            )
            text = (response.text or "").strip()
            if text:
                return text
        except Exception:
            continue
    return f"Hey! Just checking in on {topic}—how is it going?"


def _clean_text_for_speech(text: str) -> str:
    cleaned = re.sub(
        r"```[\s\S]*?```",
        " I shared the code snippet for you in the chat. ",
        text,
    )
    cleaned = re.sub(r"`([^`]+)`", r"\1", cleaned)
    cleaned = re.sub(r"\[([^\]]+)\]\([^\)]+\)", r"\1", cleaned)
    cleaned = re.sub(r"[#*_~>|]", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if len(cleaned) > 550:
        cut = cleaned[:550]
        last_punct = max(cut.rfind("."), cut.rfind("!"), cut.rfind("?"))
        cleaned = cut[: last_punct + 1] if last_punct > 200 else cut + "..."
    return cleaned


async def generate_tts_base64(text: str, persona_id: str) -> Optional[str]:
    spoken_text = _clean_text_for_speech(text or "")
    if not spoken_text:
        return None

    voice = (
        "en-US-AvaMultilingualNeural"
        if persona_id == "girlfriend"
        else "en-US-AndrewMultilingualNeural"
    )
    cache_key = hashlib.sha256(f"{voice}:{spoken_text}".encode("utf-8")).hexdigest()
    if cache_key in _TTS_CACHE:
        return _TTS_CACHE[cache_key]

    try:
        import edge_tts

        communicate = edge_tts.Communicate(spoken_text, voice, rate="+8%")
        audio_bytes = bytearray()
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio_bytes.extend(chunk["data"])

        if not audio_bytes:
            return None

        b64_audio = base64.b64encode(bytes(audio_bytes)).decode("utf-8")
        data_url = f"data:audio/mp3;base64,{b64_audio}"

        if len(_TTS_CACHE) > 120:
            _TTS_CACHE.clear()
        _TTS_CACHE[cache_key] = data_url
        return data_url
    except Exception as e:
        print("TTS generation error:", e)
        return None