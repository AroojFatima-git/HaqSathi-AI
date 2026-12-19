from __future__ import annotations

import re

from api.schemas import Scheme, SchemeMatch, UserProfile

_WEIGHTS = {
    "age": 15,
    "province": 20,
    "education_level": 20,
    "gender": 10,
    "monthly_income_pkr": 15,
    "marks_pct": 20,
}


def _canonical(value: str) -> str:
    return re.sub(r"[\s_-]+", " ", value.strip().casefold().replace("'", ""))


def _canonical_education(value: str) -> str:
    normalized = _canonical(value)
    if normalized in {"bachelor", "bachelors", "bs", "bsc", "ba", "bcom", "undergraduate"}:
        return "undergraduate"
    if normalized in {"masters", "master", "ms", "msc", "mphil", "phd", "graduate"}:
        return "graduate"
    if normalized in {"fsc", "fa", "ics", "icom", "12th", "intermediate"}:
        return "intermediate"
    if normalized in {"10th", "matriculation", "matric"}:
        return "matric"
    return normalized


def _province_matches(profile_province: str, scheme_province: str) -> bool:
    scheme_values = {_canonical(part) for part in re.split(r"[;,]", scheme_province)}
    return "all" in scheme_values or _canonical(profile_province) in scheme_values


def _evaluate(
    label: str,
    value: object | None,
    requirement: str,
    weight: int,
    predicate: bool | None,
    passed: list[str],
    failed: list[str],
    totals: list[int],
) -> None:
    totals[0] += weight
    if predicate is True:
        totals[1] += weight
        passed.append(f"{label}: {requirement}")
    else:
        failed.append(
            f"{label}: {requirement}"
            if value is not None
            else f"{label}: not provided; required to verify {requirement.lower()}"
        )


def score_scheme(profile: UserProfile, scheme: Scheme) -> SchemeMatch:
    passed: list[str] = []
    failed: list[str] = []
    totals = [0, 0]

    if scheme.min_age is not None or scheme.max_age is not None:
        requirement = "age"
        if scheme.min_age is not None and scheme.max_age is not None:
            requirement = f"age {scheme.min_age}–{scheme.max_age}"
        elif scheme.min_age is not None:
            requirement = f"minimum age {scheme.min_age}"
        else:
            requirement = f"maximum age {scheme.max_age}"
        age_match = profile.age is not None
        if age_match and scheme.min_age is not None:
            age_match = profile.age >= scheme.min_age
        if age_match and scheme.max_age is not None:
            age_match = profile.age <= scheme.max_age
        _evaluate(
            "Age",
            profile.age,
            requirement,
            _WEIGHTS["age"],
            age_match if profile.age is not None else None,
            passed,
            failed,
            totals,
        )

    if scheme.province.casefold() != "all":
        _evaluate(
            "Province",
            profile.province,
            f"province {scheme.province}",
            _WEIGHTS["province"],
            _province_matches(profile.province, scheme.province)
            if profile.province
            else None,
            passed,
            failed,
            totals,
        )

    eligible_levels = [_canonical_education(level) for level in scheme.education_levels]
    if eligible_levels:
        _evaluate(
            "Education",
            profile.education_level,
            f"education level in {', '.join(scheme.education_levels)}",
            _WEIGHTS["education_level"],
            _canonical_education(profile.education_level) in eligible_levels
            if profile.education_level
            else None,
            passed,
            failed,
            totals,
        )

    if scheme.gender.casefold() not in ("any", "all", ""):
        accepted_gender = {
            "women": {"female", "women"},
            "female": {"female", "women"},
            "male": {"male", "men"},
            "men": {"male", "men"},
        }.get(scheme.gender.casefold(), {_canonical(scheme.gender)})
        _evaluate(
            "Gender",
            profile.gender,
            f"gender {scheme.gender}",
            _WEIGHTS["gender"],
            _canonical(profile.gender) in {_canonical(item) for item in accepted_gender}
            if profile.gender
            else None,
            passed,
            failed,
            totals,
        )

    if scheme.max_income_pkr is not None:
        _evaluate(
            "Monthly income",
            profile.monthly_income_pkr,
            f"at or below PKR {scheme.max_income_pkr}",
            _WEIGHTS["monthly_income_pkr"],
            profile.monthly_income_pkr <= scheme.max_income_pkr
            if profile.monthly_income_pkr is not None
            else None,
            passed,
            failed,
            totals,
        )

    if scheme.min_marks_pct is not None:
        _evaluate(
            "Marks",
            profile.marks_pct,
            f"at least {scheme.min_marks_pct:g}%",
            _WEIGHTS["marks_pct"],
            profile.marks_pct >= scheme.min_marks_pct
            if profile.marks_pct is not None
            else None,
            passed,
            failed,
            totals,
        )

    for flag in scheme.required_flags:
        flag_value = profile.flags.get(flag)
        _evaluate(
            "Required flag",
            flag_value,
            flag.replace("_", " "),
            10,
            flag_value,
            passed,
            failed,
            totals,
        )

    if totals[0] == 0:
        failed.append("No explicit eligibility criteria are available in the scheme data.")
        score = 0
    else:
        score = round(totals[1] / totals[0] * 100)
    return SchemeMatch(
        scheme=scheme,
        score=score,
        passed_criteria=passed,
        failed_criteria=failed,
    )


def match_schemes(profile: UserProfile, schemes: list[Scheme]) -> list[SchemeMatch]:
    return sorted(
        (score_scheme(profile, scheme) for scheme in schemes),
        key=lambda match: (-match.score, match.scheme.name.casefold()),
    )
