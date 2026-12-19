from __future__ import annotations

import csv
import logging
import os
from functools import lru_cache
from pathlib import Path
from typing import Any

from api.schemas import Scheme

logger = logging.getLogger(__name__)
CSV_PATH = Path(__file__).resolve().parents[1] / "data" / "mock_schemes.csv"


class SchemeSourceError(RuntimeError):
    """Raised when a configured scheme source cannot be read."""


def _split_values(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, list):
        return [str(item).strip() for item in value if str(item).strip()]
    return [item.strip() for item in str(value).split(";") if item.strip()]


def _optional_number(value: Any, number_type: type) -> Any:
    if value is None or str(value).strip() == "":
        return None
    return number_type(value)


def _scheme_from_row(row: dict[str, Any]) -> Scheme:
    normalized = dict(row)
    for key in ("education_levels", "required_flags", "documents"):
        normalized[key] = _split_values(normalized.get(key))
    for key in ("min_age", "max_age", "max_income_pkr"):
        normalized[key] = _optional_number(normalized.get(key), int)
    normalized["min_marks_pct"] = _optional_number(
        normalized.get("min_marks_pct"), float
    )
    return Scheme.model_validate(normalized)


@lru_cache(maxsize=1)
def _load_csv_schemes() -> tuple[Scheme, ...]:
    try:
        with CSV_PATH.open("r", encoding="utf-8-sig", newline="") as source:
            rows = list(csv.DictReader(source, delimiter="|"))
        if not rows:
            raise ValueError("The scheme CSV contains no scheme rows.")
        return tuple(_scheme_from_row(row) for row in rows)
    except (OSError, ValueError) as error:
        raise SchemeSourceError(f"Unable to load schemes from {CSV_PATH.name}.") from error


def load_schemes() -> tuple[list[Scheme], str]:
    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    supabase_key = os.getenv("SUPABASE_KEY", "").strip()
    if not supabase_url and not supabase_key:
        if os.getenv("VERCEL") == "1" or os.getenv("APP_ENV", "").casefold() == "production":
            raise SchemeSourceError(
                "Supabase scheme credentials are required in production; CSV fallback is disabled."
            )
        return list(_load_csv_schemes()), "csv"
    if not supabase_url or not supabase_key:
        raise SchemeSourceError(
            "Both SUPABASE_URL and SUPABASE_KEY must be configured to load live schemes."
        )

    try:
        from supabase import create_client

        result = create_client(supabase_url, supabase_key).table("schemes").select("*").execute()
        rows = result.data
        if not rows:
            raise SchemeSourceError(
                "The Supabase schemes table is empty. Add scheme rows before running analysis."
            )
        return [_scheme_from_row(row) for row in rows], "supabase"
    except SchemeSourceError:
        raise
    except Exception as error:
        logger.exception("Unable to load schemes from configured Supabase source.")
        if getattr(error, "code", None) == "42501" or "42501" in str(error):
            raise SchemeSourceError(
                "The Supabase API role cannot read public.schemes. Grant it SELECT access, then retry."
            ) from error
        raise SchemeSourceError("The configured Supabase scheme source is unavailable.") from error
