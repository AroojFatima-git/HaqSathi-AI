from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

PreferredLanguage = Literal["en", "roman_urdu", "ur"]


class UserProfile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    age: int | None = Field(default=None, ge=0, le=120)
    province: str | None = None
    education_level: str | None = None
    gender: str | None = None
    occupation: str | None = None
    monthly_income_pkr: int | None = Field(default=None, ge=0)
    marks_pct: float | None = Field(default=None, ge=0, le=100)
    flags: dict[str, bool] = Field(default_factory=dict)

    @field_validator("province", "education_level", "gender", "occupation")
    @classmethod
    def strip_profile_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class Scheme(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    name: str
    category: str = ""
    province: str = "all"
    education_levels: list[str] = Field(default_factory=list)
    gender: str = "any"
    min_age: int | None = None
    max_age: int | None = None
    max_income_pkr: int | None = None
    min_marks_pct: float | None = None
    required_flags: list[str] = Field(default_factory=list)
    documents: list[str] = Field(default_factory=list)
    description_en: str = ""
    description_urdu: str = ""
    official_url: str = ""
    deadline_status: str = ""


class SchemeMatch(BaseModel):
    scheme: Scheme
    score: int = Field(ge=0, le=100)
    passed_criteria: list[str]
    failed_criteria: list[str]


class DocumentTip(BaseModel):
    document: str
    tip_roman_urdu: str


class AnalyzeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    profile: UserProfile | None = None
    message: str | None = Field(default=None, max_length=5000)
    preferred_language: PreferredLanguage = "en"


class AnalyzeResponse(BaseModel):
    profile: UserProfile
    matches: list[SchemeMatch]
    documents: list[DocumentTip]
    data_source: Literal["csv", "supabase"]


class ChatTurn(BaseModel):
    role: Literal["assistant", "user"]
    content: str = Field(min_length=1, max_length=1000)


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message: str = Field(min_length=1, max_length=5000)
    profile: UserProfile | None = None
    matched_schemes: list[SchemeMatch] | None = None
    conversation_history: list[ChatTurn] = Field(default_factory=list, max_length=8)
    preferred_language: PreferredLanguage = "en"


class ChatResponse(BaseModel):
    reply: str
    profile: UserProfile
    matches: list[SchemeMatch]
    data_source: Literal["csv", "supabase"]


class HealthResponse(BaseModel):
    status: Literal["ok"]
