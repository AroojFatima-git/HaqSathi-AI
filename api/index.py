from __future__ import annotations

import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from api.agents.document_agent import collect_documents
from api.agents.eligibility_agent import match_schemes
from api.agents.guidance_agent import answer_chat
from api.agents.profile_agent import build_profile
from api.schemas import (
    AnalyzeRequest,
    AnalyzeResponse,
    ChatRequest,
    ChatResponse,
    HealthResponse,
)
from api.schemes import SchemeSourceError, load_schemes

PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env.local")
load_dotenv(PROJECT_ROOT / ".env")
logger = logging.getLogger(__name__)
app = FastAPI(title="HaqSathi AI API")

configured_origins = os.getenv("CORS_ORIGINS", "*")
allowed_origins = (
    ["*"]
    if configured_origins.strip() == "*"
    else [origin.strip() for origin in configured_origins.split(",") if origin.strip()]
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


def _load_source():
    try:
        return load_schemes()
    except SchemeSourceError as error:
        logger.error("Scheme data source failed: %s", error)
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.get("/", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    return HealthResponse(status="ok")


@app.post("/api/analyze", response_model=AnalyzeResponse)
def analyze(request: AnalyzeRequest) -> AnalyzeResponse:
    if request.profile is None and not request.message:
        raise HTTPException(
            status_code=422,
            detail="Provide a structured profile or a free-text message.",
        )
    profile = build_profile(request.profile, request.message)
    schemes, data_source = _load_source()
    matches = match_schemes(profile, schemes)
    return AnalyzeResponse(
        profile=profile,
        matches=matches,
        documents=collect_documents(matches, request.preferred_language),
        data_source=data_source,
    )


@app.post("/api/chat", response_model=ChatResponse)
def chat(request: ChatRequest) -> ChatResponse:
    profile = build_profile(request.profile, request.message)
    schemes, data_source = _load_source()
    # Recompute matches from the active source instead of trusting client-supplied results.
    matches = match_schemes(profile, schemes)
    return ChatResponse(
        reply=answer_chat(
            request.message,
            profile,
            matches,
            request.preferred_language,
            request.conversation_history,
        ),
        profile=profile,
        matches=matches,
        data_source=data_source,
    )
