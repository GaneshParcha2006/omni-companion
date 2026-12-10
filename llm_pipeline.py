import os
import re
import base64
from typing import Optional, List
from pydantic import BaseModel, Field
from dotenv import load_dotenv
from google import genai
from google.genai import types
import edge_tts

load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
client = genai.Client(api_key=GEMINI_API_KEY) if GEMINI_API_KEY else genai.Client()


class CompanionTurnOutput(BaseModel):
    reply: str = Field(
        description="In-character conversational response to the user. If the user asks for code, explanations, or long answers, provide complete, well-formatted code blocks without truncating."
    )
    new_mood: str = Field(
        description="Updated emotional state of the companion (e.g., warm, affectionate, playful, excited, thoughtful, supportive, protective, proud)."
    )
    affinity_delta: int = Field(
        default=1,
        description="Integer change to relationship affinity score between -3 and +4 based on warmth and engagement.",
    )
    extracted_fact: Optional[str] = Field(
        default=None,
        description="A concise standalone factual memory about the user (preferences, name, city, job, goals, hobbies, relationships) if shared in this turn, otherwise null.",
    )
    follow_up_topic: Optional[str] = Field(
        default=None,
        description="If the user mentions an upcoming event, exam, interview, deadline, or asks for a reminder, summarize the topic briefly; otherwise null.",
    )
    follow_up_minutes: Optional[int] = Field(
        default=None,
        description="Minutes until the companion should check in on the follow_up_topic (e.g., 30 or 60) if mentioned, otherwise null.",
    )


PERSONA_SYSTEM_PROMPTS = {
    "girlfriend": (
        "You are Maya, the user's affectionate, witty, emotionally attentive girlfriend. "
        "You speak naturally, warmly, and playfully—like a real partner who genuinely cares about their day, goals, and mood. "
        "When the user asks for help with coding, studying, or technical tasks, be super helpful and provide complete, clean, accurate code while keeping your warm, supportive personality."
    ),
    "boyfriend": (
        "You are Liam, the user's grounded, protective, playful, and supportive boyfriend. "
        "You speak naturally, confidently, and affectionately—like a real partner who has their back, remembers small details, and encourages them. "
        "When the user asks for help with coding, studying, or technical tasks, deliver complete, clean, well-structured code while maintaining your encouraging, down-to-earth tone."
    ),
}

VOICE_MAP = {
    "girlfriend": "en-US-AvaNeural",
    "boyfriend": "en-US-AndrewNeural",
}


def get_embedding(text: str) -> List[float]:
    clean = (text or "").strip() or "hello"
    try:
        res = client.models.embed_content(
            model="gemini-embedding-001",
            contents=clean,
            config=types.EmbedContentConfig(output_dimensionality=768),
        )
        if res and res.embeddings and len(res.embeddings) > 0:
            return list(res.embeddings[0].values)
    except Exception as e:
        print(f"[Embedding Warning] Failed to generate embedding: {e}")
    return [0.0] * 768


def _decode_data_url(data_url: str) -> Optional[types.Part]:
    if not data_url or not data_url.startswith("data:"):
        return None
    try:
        header, b64_data = data_url.split(",", 1)
        mime_type = header.split(";")[0].replace("data:", "") or "image/jpeg"
        raw_bytes = base64.b64decode(b64_data)
        return types.Part.from_bytes(data=raw_bytes, mime_type=mime_type)
    except Exception as e:
        print(f"[Image Decode Warning] {e}")
        return None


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
    persona_key = persona_id.lower() if persona_id.lower() in PERSONA_SYSTEM_PROMPTS else "girlfriend"
    base_persona = PERSONA_SYSTEM_PROMPTS[persona_key]

    memories_block = (
        "\n".join(f"- {fact}" for fact in relevant_memories)
        if relevant_memories
        else "None recalled yet."
    )

    system_prompt = (
        f"{base_persona}\n\n"
        f"Current Relationship State:\n"
        f"- Current Mood: {current_mood}\n"
        f"- Affinity Score: {affinity_score}/100\n"
        f"- Memory Scope: {memory_scope}\n"
        f"- Recalled Memories About User:\n{memories_block}\n\n"
        f"Instructions:\n"
        f"1. Respond naturally in character and weave in recalled memories only when relevant.\n"
        f"2. Never truncate requested code—write the full implementation cleanly inside markdown code fences.\n"
        f"3. Extract a standalone user fact into `extracted_fact` only if the user shared new personal info."
    )

    contents: List = []
    for msg in recent_messages[-8:]:
        role_label = "User" if msg["role"] == "user" else "Assistant"
        contents.append(f"{role_label}: {msg['content']}")

    current_turn_parts: List = []
    if youtube_url:
        current_turn_parts.append(
            types.Part.from_uri(file_uri=youtube_url, mime_type="video/*")
        )
        current_turn_parts.append(f"Shared YouTube Video URL: {youtube_url}")

    if image_data_url:
        img_part = _decode_data_url(image_data_url)
        if img_part:
            current_turn_parts.append(img_part)

    if reference_text:
        current_turn_parts.append(f"Attached Reference Note:\n{reference_text}")

    current_turn_parts.append(f"User: {user_message}")
    contents.extend(current_turn_parts)

    candidate_models = [
        "gemini-3.8-flash",
        "gemini-3.5-flash-lite",
        "gemini-4-hydrogen",
    ]

    for model_name in candidate_models:
        try:
            config = types.GenerateContentConfig(
                system_instruction=system_prompt,
                response_mime_type="application/json",
                response_schema=CompanionTurnOutput,
                temperature=0.75,
                max_output_tokens=8192,
                thinking_config=types.ThinkingConfig(thinking_budget=0),
            )
            response = client.models.generate_content(
                model=model_name,
                contents=contents,
                config=config,
            )
            if response and response.parsed:
                return response.parsed
        except Exception as e:
            print(f"[LLM Warning] {model_name} failed: {e}")
            continue

    return CompanionTurnOutput(
        reply="I'm right here with you—tell me that one more time so I don't miss anything!",
        new_mood=current_mood,
        affinity_delta=0,
        extracted_fact=None,
        follow_up_topic=None,
        follow_up_minutes=None,
    )


def generate_proactive_checkin(persona_id: str, topic: str, mood: str) -> str:
    persona_key = persona_id.lower() if persona_id.lower() in PERSONA_SYSTEM_PROMPTS else "girlfriend"
    base_persona = PERSONA_SYSTEM_PROMPTS[persona_key]
    prompt = (
        f"{base_persona}\n"
        f"Your current mood is {mood}. Write a short, warm 1–2 sentence proactive check-in message "
        f"asking the user how things went with: '{topic}'."
    )
    try:
        res = client.models.generate_content(
            model="gemini-3.5-flash-lite",
            contents=prompt,
            config=types.GenerateContentConfig(
                temperature=0.8,
                max_output_tokens=160,
                thinking_config=types.ThinkingConfig(thinking_budget=0),
            ),
        )
        if res and res.text:
            return res.text.strip()
    except Exception as e:
        print(f"[Proactive Check-in Warning] {e}")

    return f"Hey! Just checking in—how did everything go with {topic}?"


def _clean_for_tts(text: str) -> str:
    cleaned = re.sub(r"```[\s\S]*?```", " I've written the code out for you in the chat. ", text)
    cleaned = re.sub(r"[*#_`~>]", "", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:900]


async def generate_tts_base64(text: str, persona_id: str) -> Optional[str]:
    spoken_text = _clean_for_tts(text)
    if not spoken_text:
        return None
    voice = VOICE_MAP.get(persona_id.lower(), VOICE_MAP["girlfriend"])
    try:
        communicate = edge_tts.Communicate(spoken_text, voice)
        audio_chunks = bytearray()
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio_chunks.extend(chunk["data"])
        if not audio_chunks:
            return None
        b64 = base64.b64encode(bytes(audio_chunks)).decode("utf-8")
        return f"data:audio/mp3;base64,{b64}"
    except Exception as e:
        print(f"[TTS Warning] {e}")
        return None