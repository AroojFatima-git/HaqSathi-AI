from __future__ import annotations

import re
from typing import Any

from api.schemas import UserProfile

_PROVINCES = {
    "punjab": ("Punjab", r"\bpunjab\b"),
    "sindh": ("Sindh", r"\bsindh\b"),
    "khyber pakhtunkhwa": ("Khyber Pakhtunkhwa", r"\b(?:kpk|kp|khyber pakhtunkhwa)\b"),
    "balochistan": ("Balochistan", r"\bbalochistan\b"),
    "islamabad": ("Islamabad", r"\b(?:islamabad|ict)\b"),
    "gilgit-baltistan": ("Gilgit-Baltistan", r"\b(?:gilgit baltistan|gb)\b"),
    "azad jammu and kashmir": ("Azad Jammu and Kashmir", r"\b(?:ajk|azad kashmir)\b"),
}
_EDUCATION_LEVELS = (
    ("undergraduate", r"\b(?:undergraduate|bachelor'?s?|bs|bsc|ba|bcom)\b"),
    ("graduate", r"\b(?:graduate|master'?s?|ms|msc|mphil|phd)\b"),
    ("intermediate", r"\b(?:intermediate|fsc|fa|ics|icom|12th)\b"),
    ("matric", r"\b(?:matric|matriculation|10th)\b"),
)
_NUMBER = r"(\d[\d,]*(?:\.\d+)?)"


def _first_match(patterns: tuple[str, ...], message: str, cast: Any) -> Any:
    for pattern in patterns:
        match = re.search(pattern, message, flags=re.IGNORECASE)
        if match:
            try:
                return cast(match.group(1).replace(",", ""))
            except ValueError:
                return None
    return None


def extract_from_message(message: str | None) -> dict[str, Any]:
    if not message:
        return {}
    text = message.casefold()
    extracted: dict[str, Any] = {}

    age = _first_match(
        (
            rf"\b(?:i am|i'm|age is|age|meri umar|umar|meri age)\s*(?:is|hai|:|=)?\s*{_NUMBER}",
            rf"\b{_NUMBER}\s*(?:years? old|saal ka|saal ki|years?)\b",
        ),
        text,
        lambda value: int(float(value)),
    )
    if age is not None and 0 <= age <= 120:
        extracted["age"] = age

    income = _first_match(
        (
            rf"\b(?:monthly income|family income|income|mahina(?:war)? aamdani|ghar ki income)\D{{0,20}}(?:rs\.?|pkr|₨)?\s*{_NUMBER}",
            rf"\b{_NUMBER}\s*(?:pkr|rs\.?|rupees?)\s*(?:per month|monthly|mahina(?:war)?)\b",
        ),
        text,
        lambda value: int(float(value)),
    )
    if income is not None and income >= 0:
        extracted["monthly_income_pkr"] = income

    marks = _first_match(
        (
            rf"\b(?:marks?|percentage|score)\s*(?:(?:are|is)\s*)?[:=]?\s*{_NUMBER}\s*%?",
            rf"\b{_NUMBER}\s*%\s*(?:marks?|in exams?)\b",
            rf"\b{_NUMBER}\s*marks?\b",
        ),
        text,
        float,
    )
    if marks is not None and 0 <= marks <= 100:
        extracted["marks_pct"] = marks

    for province, (label, pattern) in _PROVINCES.items():
        if re.search(pattern, text):
            extracted["province"] = label
            if province == "punjab" and re.search(
                r"\b(?:punjab domicile|domicile in punjab|domiciled in punjab)\b",
                text,
            ):
                extracted.setdefault("flags", {})["punjab_domicile"] = True
            break

    for level, pattern in _EDUCATION_LEVELS:
        if re.search(pattern, text):
            extracted["education_level"] = level
            break

    if re.search(r"\b(?:female|woman|women|larki|aurat)\b", text):
        extracted["gender"] = "female"
    elif re.search(r"\b(?:male|man|men|larka|mard)\b", text):
        extracted["gender"] = "male"

    flags = extracted.setdefault("flags", {})
    if re.search(r"\b(?:enrolled|currently studying|student|university mein parh)\b", text):
        flags["is_student"] = True
    if re.search(r"\benrolled in (?:a )?participating institution\b", text):
        flags["enrolled_in_participating_institution"] = True
    if re.search(r"\benrolled in (?:an )?eligible public institution\b", text):
        flags["enrolled_in_eligible_public_institution"] = True
    if re.search(
        r"\b(?:i have financial need|i am facing financial hardship|low income|"
        r"kam aamdani|maali mushkilat|ghar ki aamdani kam)\b",
        text,
    ):
        flags["demonstrated_financial_need"] = True
    if re.search(
        r"\b(?:bisp survey mein identified|identified in bisp survey|"
        r"8171 se eligible|bisp confirmed eligible)\b",
        text,
    ):
        flags["eligible_household_identified_through_bisp_survey"] = True
    if not flags:
        extracted.pop("flags", None)
    return extracted


def build_profile(
    structured: UserProfile | None,
    message: str | None,
) -> UserProfile:
    extracted = extract_from_message(message)
    if structured is not None:
        for key, value in structured.model_dump(exclude_none=True).items():
            if key == "flags":
                extracted.setdefault("flags", {}).update(value)
            else:
                extracted[key] = value
    return UserProfile.model_validate(extracted)
