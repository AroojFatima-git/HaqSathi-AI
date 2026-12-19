from __future__ import annotations

from api.agents.llm_client import generate_text
from api.schemas import DocumentTip, PreferredLanguage, SchemeMatch

_DOCUMENT_LABELS = {
    "cnic": "CNIC",
    "cnic_or_b_form": "CNIC ya B-Form",
    "domicile": "Domicile certificate",
    "academic_transcripts": "Academic transcripts",
    "admission_or_enrollment_proof": "Admission ya enrollment proof",
    "enrollment_proof": "Enrollment proof",
    "student_id": "Student ID card",
    "income_certificate": "Income certificate",
    "household_information": "Household information",
}

_DOCUMENT_FALLBACKS = {
    "cnic": "Apna CNIC NADRA se banwaen ya qareebi NADRA centre se maloomat lein.",
    "cnic_or_b_form": "CNIC ke liye NADRA aur B-Form ke liye qareebi NADRA centre se rabta karein.",
    "domicile": "Apne district ke DC office ya official e-Khidmat centre se domicile ka tareeqa confirm karein.",
    "academic_transcripts": "Apne school, college ya university ke examination office se official transcripts maangein.",
    "admission_or_enrollment_proof": "Apne college ya university ke admissions office se enrollment letter lein.",
    "enrollment_proof": "Apne institute ke student affairs ya registrar office se enrollment proof lein.",
    "student_id": "Apne institute ke student affairs office se student ID hasil karein.",
    "income_certificate": "Apne employer ya local authority se income certificate ka official tareeqa confirm karein.",
    "household_information": "Gharane ki maloomat tayyar rakhein aur BISP ke official channel par required details confirm karein.",
}

_DOCUMENT_FALLBACKS_EN = {
    "cnic": "Apply for a CNIC through NADRA or contact a nearby NADRA centre for current requirements.",
    "cnic_or_b_form": "Contact NADRA for the current process to obtain a CNIC or B-Form.",
    "domicile": "Check the current domicile process with your district DC office or official e-Khidmat centre.",
    "academic_transcripts": "Request official transcripts from your school, college, or university examination office.",
    "admission_or_enrollment_proof": "Request an enrollment letter from your college or university admissions office.",
    "enrollment_proof": "Ask your institute's student affairs or registrar office for proof of enrollment.",
    "student_id": "Request a student ID from your institute's student affairs office.",
    "income_certificate": "Ask your employer or local authority how to obtain an official income certificate.",
    "household_information": "Prepare household details and confirm current requirements through an official BISP channel.",
}

_DOCUMENT_FALLBACKS_UR = {
    "cnic": "شناختی کارڈ کے لیے نادرا سے رابطہ کریں یا قریبی نادرا مرکز سے موجودہ تقاضے معلوم کریں۔",
    "cnic_or_b_form": "شناختی کارڈ یا ب فارم کے موجودہ طریقۂ کار کے لیے نادرا سے رابطہ کریں۔",
    "domicile": "ڈومیسائل کے موجودہ طریقۂ کار کے لیے اپنے ضلع کے ڈی سی دفتر یا سرکاری ای خدمت مرکز سے معلومات لیں۔",
    "academic_transcripts": "سرکاری ٹرانسکرپٹس کے لیے اپنے اسکول، کالج یا یونیورسٹی کے امتحانی دفتر سے رابطہ کریں۔",
    "admission_or_enrollment_proof": "داخلے یا انرولمنٹ کے خط کے لیے اپنے کالج یا یونیورسٹی کے داخلہ دفتر سے رابطہ کریں۔",
    "enrollment_proof": "انرولمنٹ کے ثبوت کے لیے اپنے ادارے کے طلبہ امور یا رجسٹرار دفتر سے رابطہ کریں۔",
    "student_id": "اسٹوڈنٹ آئی ڈی کے لیے اپنے ادارے کے طلبہ امور کے دفتر سے رابطہ کریں۔",
    "income_certificate": "آمدنی کے سرکاری سرٹیفکیٹ کے لیے اپنے آجر یا متعلقہ مقامی ادارے سے طریقۂ کار معلوم کریں۔",
    "household_information": "گھرانے کی معلومات تیار رکھیں اور بی آئی ایس پی کے سرکاری ذریعے سے موجودہ تقاضے معلوم کریں۔",
}


def _label(document_id: str) -> str:
    return _DOCUMENT_LABELS.get(
        document_id.casefold(),
        document_id.replace("_", " ").strip().capitalize(),
    )


def _fallback(document_id: str, preferred_language: PreferredLanguage) -> str:
    fallback_by_language = {
        "en": _DOCUMENT_FALLBACKS_EN,
        "roman_urdu": _DOCUMENT_FALLBACKS,
        "ur": _DOCUMENT_FALLBACKS_UR,
    }
    fallback = fallback_by_language[preferred_language].get(document_id.casefold())
    if fallback:
        return fallback
    if preferred_language == "ur":
        return f"{_label(document_id)} کے لیے متعلقہ سرکاری ادارے یا اپنے تعلیمی ادارے سے رابطہ کریں۔"
    if preferred_language == "en":
        return f"Contact the relevant official agency or your educational institution about {_label(document_id)}."
    return f"{_label(document_id)} ke liye mutaliqa official idare ya apne taleemi idare se rabta karein."


def collect_documents(
    matches: list[SchemeMatch],
    preferred_language: PreferredLanguage = "roman_urdu",
) -> list[DocumentTip]:
    document_ids: dict[str, str] = {}
    for match in matches:
        if match.score < 60:
            continue
        for document in match.scheme.documents:
            document_ids.setdefault(document.casefold(), document)

    tips: list[DocumentTip] = []
    language_instructions = {
        "en": "Write in clear, concise English.",
        "roman_urdu": "Write in concise Roman Urdu using Latin script.",
        "ur": "Write in clear, concise Urdu using Urdu script.",
    }
    for document_id in document_ids.values():
        fallback = _fallback(document_id, preferred_language)
        prompt = (
            "Write one brief tip explaining where/how to obtain this "
            "application document. Use only general, careful advice; do not claim "
            f"guaranteed procedures or invent an office. "
            f"{language_instructions[preferred_language]} "
            f"Document: {_label(document_id)}. "
            "Return only the tip."
        )
        tips.append(
            DocumentTip(
                document=_label(document_id),
                tip_roman_urdu=generate_text(prompt, fallback),
            )
        )
    return tips
