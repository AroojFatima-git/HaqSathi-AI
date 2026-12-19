from __future__ import annotations

import csv
import os
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from supabase import create_client

ROOT = Path(__file__).resolve().parents[1]
CSV_PATH = ROOT / "data" / "mock_schemes.csv"
EXPECTED_COLUMNS = (
    "id",
    "name",
    "category",
    "province",
    "education_levels",
    "gender",
    "min_age",
    "max_age",
    "max_income_pkr",
    "min_marks_pct",
    "required_flags",
    "documents",
    "description_en",
    "description_urdu",
    "official_url",
    "deadline_status",
)
LIST_COLUMNS = {"education_levels", "required_flags", "documents"}
INTEGER_COLUMNS = {"min_age", "max_age", "max_income_pkr"}


def _optional_number(value: str, number_type: type) -> Any:
    value = value.strip()
    return number_type(value) if value else None


def _read_schemes() -> list[dict[str, Any]]:
    with CSV_PATH.open("r", encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source, delimiter="|")
        if tuple(reader.fieldnames or ()) != EXPECTED_COLUMNS:
            raise ValueError(
                f"{CSV_PATH.name} headers do not match the expected scheme schema."
            )

        schemes: list[dict[str, Any]] = []
        for line_number, row in enumerate(reader, start=2):
            if None in row:
                raise ValueError(f"Unexpected extra CSV values on line {line_number}.")
            scheme: dict[str, Any] = {
                key: (value or "").strip() for key, value in row.items()
            }
            if not scheme["id"] or not scheme["name"]:
                raise ValueError(f"Missing scheme id or name on line {line_number}.")

            for key in LIST_COLUMNS:
                scheme[key] = [
                    item.strip() for item in scheme[key].split(";") if item.strip()
                ]
            for key in INTEGER_COLUMNS:
                scheme[key] = _optional_number(scheme[key], int)
            scheme["min_marks_pct"] = _optional_number(
                scheme["min_marks_pct"], float
            )
            schemes.append(scheme)

    if not schemes:
        raise ValueError(f"No scheme rows found in {CSV_PATH.name}.")
    return schemes


def main() -> None:
    load_dotenv(ROOT / ".env")
    supabase_url = os.getenv("SUPABASE_URL")
    supabase_key = os.getenv("SUPABASE_KEY")
    if not supabase_url or not supabase_key:
        raise SystemExit("Set SUPABASE_URL and SUPABASE_KEY in the environment or .env.")

    schemes = _read_schemes()
    result = (
        create_client(supabase_url, supabase_key)
        .table("schemes")
        .upsert(schemes, on_conflict="id")
        .execute()
    )
    count = len(result.data) if result.data is not None else len(schemes)
    print(f"Upserted {count} schemes into public.schemes.")


if __name__ == "__main__":
    main()
