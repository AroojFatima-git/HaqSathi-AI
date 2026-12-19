from __future__ import annotations

import json
import logging
import os
from urllib.request import Request, urlopen

logger = logging.getLogger(__name__)
OPENROUTER_MODEL = "deepseek/deepseek-v4.1-flash"


def generate_text(
    prompt: str,
    fallback: str,
    system_instruction: str | None = None,
) -> str:
    """Try Gemini, OpenRouter, then Groq before returning the grounded fallback."""
    gemini_key = os.getenv("GEMINI_API_KEY")
    if gemini_key:
        try:
            from google import genai
            from google.genai import types

            client = genai.Client(api_key=gemini_key)
            if system_instruction:
                response = client.models.generate_content(
                    model="gemini-3.8-flash",
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=system_instruction
                    ),
                )
            else:
                response = client.models.generate_content(
                    model="gemini-3.8-flash",
                    contents=prompt,
                )
            text = (response.text or "").strip()
            if text:
                return text
            logger.warning("Gemini returned an empty response; trying OpenRouter.")
        except Exception:
            logger.exception("Gemini request failed; trying OpenRouter.")

    openrouter_key = os.getenv("OPENROUTER_API_KEY")
    if openrouter_key:
        try:
            messages = [{"role": "user", "content": prompt}]
            if system_instruction:
                messages.insert(0, {"role": "system", "content": system_instruction})
            request = Request(
                "https://openrouter.ai/api/v1/chat/completions",
                data=json.dumps(
                    {
                        "model": OPENROUTER_MODEL,
                        "messages": messages,
                        "temperature": 0.2,
                    }
                ).encode("utf-8"),
                headers={
                    "Authorization": f"Bearer {openrouter_key}",
                    "Content-Type": "application/json",
                    "X-OpenRouter-Title": "HaqSathi AI",
                },
                method="POST",
            )
            with urlopen(request, timeout=60) as response:
                result = json.load(response)
            choices = result.get("choices", [])
            text = (
                choices[0].get("message", {}).get("content") or ""
                if choices
                else ""
            ).strip()
            if text:
                return text
            logger.warning("OpenRouter returned an empty response; trying Groq.")
        except Exception:
            logger.exception("OpenRouter request failed; trying Groq.")

    groq_key = os.getenv("GROQ_API_KEY")
    if groq_key:
        try:
            from groq import Groq

            messages = [{"role": "user", "content": prompt}]
            if system_instruction:
                messages.insert(0, {"role": "system", "content": system_instruction})
            response = Groq(api_key=groq_key).chat.completions.create(
                model="openai/gpt-oss-120b",
                messages=messages,
                temperature=0.2,
            )
            text = (response.choices[0].message.content or "").strip()
            if text:
                return text
            logger.warning("Groq returned an empty response; using rule-based fallback.")
        except Exception:
            logger.exception("Groq request failed; using rule-based fallback.")

    return fallback
