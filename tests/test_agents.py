import io
import json
import os
import unittest
from types import ModuleType, SimpleNamespace
from unittest.mock import Mock, patch

from api.agents import document_agent, guidance_agent
from api.agents.eligibility_agent import match_schemes, score_scheme
from api.agents.llm_client import generate_text
from api.agents.profile_agent import build_profile
from api.analyze import app as vercel_analyze_app
from api.chat import app as vercel_chat_app
from api.index import app
from api.schemas import AnalyzeRequest, ChatRequest, ChatTurn, Scheme, SchemeMatch, UserProfile
from api.schemes import SchemeSourceError, load_schemes
from fastapi.testclient import TestClient


class AgentTests(unittest.TestCase):
    def test_extracts_supported_fields_from_roman_urdu_and_english(self):
        profile = build_profile(
            None,
            "I'm 21 years old, from Punjab, BS student, female, 65% marks, "
            "monthly income PKR 45,000, Punjab domicile and enrolled.",
        )

        self.assertEqual(profile.age, 21)
        self.assertEqual(profile.province, "Punjab")
        self.assertEqual(profile.education_level, "undergraduate")
        self.assertEqual(profile.gender, "female")
        self.assertEqual(profile.marks_pct, 65)
        self.assertEqual(profile.monthly_income_pkr, 45000)
        self.assertTrue(profile.flags["punjab_domicile"])
        self.assertTrue(profile.flags["is_student"])
        self.assertNotIn("enrolled_in_participating_institution", profile.flags)
        inferred = build_profile(None, "I am a student from Punjab.")
        self.assertNotIn("punjab_domicile", inferred.flags)
        self.assertNotIn("enrolled_in_eligible_public_institution", inferred.flags)
        inferred = build_profile(None, "I am looking for need-based scholarships.")
        self.assertNotIn("demonstrated_financial_need", inferred.flags)
        verified = build_profile(
            None,
            "I am enrolled in a participating institution and I have financial need.",
        )
        self.assertTrue(verified.flags["enrolled_in_participating_institution"])
        self.assertTrue(verified.flags["demonstrated_financial_need"])
        self.assertEqual(build_profile(None, "I got 80 marks").marks_pct, 80)

    def test_score_uses_only_recorded_scheme_criteria(self):
        scheme = Scheme(
            id="test",
            name="Test scheme",
            province="Punjab",
            education_levels=["undergraduate"],
            min_age=18,
            max_age=30,
            max_income_pkr=50000,
            min_marks_pct=60,
            required_flags=["punjab_domicile"],
        )
        profile = UserProfile(
            age=17,
            province="Punjab",
            education_level="BS",
            monthly_income_pkr=40000,
            marks_pct=75,
            flags={"punjab_domicile": True},
        )

        match = score_scheme(profile, scheme)

        self.assertEqual(match.score, 85)
        self.assertTrue(any("Age:" in criterion for criterion in match.failed_criteria))
        self.assertTrue(any("Education:" in criterion for criterion in match.passed_criteria))

    def test_documents_are_deduplicated_and_limited_to_60_plus_matches(self):
        first = SchemeMatch(
            scheme=Scheme(id="one", name="One", documents=["cnic", "domicile"]),
            score=80,
            passed_criteria=[],
            failed_criteria=[],
        )
        second = SchemeMatch(
            scheme=Scheme(id="two", name="Two", documents=["cnic"]),
            score=60,
            passed_criteria=[],
            failed_criteria=[],
        )
        excluded = SchemeMatch(
            scheme=Scheme(id="three", name="Three", documents=["transcript"]),
            score=59,
            passed_criteria=[],
            failed_criteria=[],
        )

        with patch.object(document_agent, "generate_text", side_effect=lambda _p, fallback: fallback):
            documents = document_agent.collect_documents([first, second, excluded])

        self.assertEqual([document.document for document in documents], ["CNIC", "Domicile certificate"])

    def test_document_fallbacks_follow_selected_language(self):
        match = SchemeMatch(
            scheme=Scheme(id="one", name="One", documents=["cnic"]),
            score=60,
            passed_criteria=[],
            failed_criteria=[],
        )

        for language, expected in (
            ("en", "Apply for a CNIC"),
            ("roman_urdu", "Apna CNIC"),
            ("ur", "شناختی کارڈ"),
        ):
            with self.subTest(language=language):
                with patch.object(document_agent, "generate_text", side_effect=lambda _p, fallback: fallback):
                    documents = document_agent.collect_documents([match], language)
                self.assertIn(expected, documents[0].tip_roman_urdu)

    def test_missing_llm_keys_return_supplied_fallback(self):
        with patch.dict(
            os.environ,
            {
                "GEMINI_API_KEY": "",
                "OPENROUTER_API_KEY": "",
                "GROQ_API_KEY": "",
            },
        ):
            self.assertEqual(generate_text("prompt", "rule-based answer"), "rule-based answer")

    def test_groq_fallback_uses_current_production_model(self):
        groq_client = Mock()
        groq_client.chat.completions.create.return_value = SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content="Groq response"))]
        )
        groq_module = SimpleNamespace(Groq=Mock(return_value=groq_client))

        with (
            patch.dict(
                os.environ,
                {
                    "GEMINI_API_KEY": "",
                    "OPENROUTER_API_KEY": "",
                    "GROQ_API_KEY": "test-key",
                },
            ),
            patch.dict("sys.modules", {"groq": groq_module}),
        ):
            response = generate_text("prompt", "fallback", "Use grounded, professional output.")

        self.assertEqual(response, "Groq response")
        self.assertEqual(
            groq_client.chat.completions.create.call_args.kwargs["model"],
            "openai/gpt-oss-120b",
        )
        self.assertEqual(
            groq_client.chat.completions.create.call_args.kwargs["messages"][0],
            {"role": "system", "content": "Use grounded, professional output."},
        )

    def test_gemini_uses_current_flash_model(self):
        gemini_client = Mock()
        gemini_client.models.generate_content.return_value = SimpleNamespace(
            text="Gemini response"
        )
        google_module = ModuleType("google")
        genai_module = ModuleType("google.genai")
        types_module = ModuleType("google.genai.types")
        genai_module.Client = Mock(return_value=gemini_client)
        genai_module.types = types_module
        types_module.GenerateContentConfig = Mock(return_value="config")
        google_module.genai = genai_module

        with (
            patch.dict(
                os.environ,
                {
                    "GEMINI_API_KEY": "test-key",
                    "OPENROUTER_API_KEY": "",
                    "GROQ_API_KEY": "",
                },
            ),
            patch.dict(
                "sys.modules",
                {
                    "google": google_module,
                    "google.genai": genai_module,
                    "google.genai.types": types_module,
                },
            ),
        ):
            response = generate_text(
                "prompt",
                "fallback",
                "Use grounded, professional output.",
            )

        self.assertEqual(response, "Gemini response")
        gemini_client.models.generate_content.assert_called_once_with(
            model="gemini-3.8-flash",
            contents="prompt",
            config="config",
        )

    def test_openrouter_is_used_after_gemini_fails(self):
        gemini_client = Mock()
        gemini_client.models.generate_content.return_value = SimpleNamespace(text="")
        google_module = ModuleType("google")
        genai_module = ModuleType("google.genai")
        types_module = ModuleType("google.genai.types")
        genai_module.Client = Mock(return_value=gemini_client)
        genai_module.types = types_module
        types_module.GenerateContentConfig = Mock(return_value="config")
        google_module.genai = genai_module
        response_body = io.BytesIO(
            json.dumps(
                {"choices": [{"message": {"content": "OpenRouter response"}}]}
            ).encode("utf-8")
        )

        with (
            patch.dict(
                os.environ,
                {
                    "GEMINI_API_KEY": "gemini-test-key",
                    "OPENROUTER_API_KEY": "openrouter-test-key",
                    "GROQ_API_KEY": "",
                },
            ),
            patch.dict(
                "sys.modules",
                {
                    "google": google_module,
                    "google.genai": genai_module,
                    "google.genai.types": types_module,
                },
            ),
            patch(
                "api.agents.llm_client.urlopen",
                return_value=response_body,
            ) as openrouter_request,
        ):
            response = generate_text(
                "prompt",
                "fallback",
                "Use grounded, professional output.",
            )

        self.assertEqual(response, "OpenRouter response")
        request = openrouter_request.call_args.args[0]
        self.assertEqual(
            request.full_url,
            "https://openrouter.ai/api/v1/chat/completions",
        )
        self.assertEqual(
            json.loads(request.data),
            {
                "model": "deepseek/deepseek-v4.1-flash",
                "messages": [
                    {"role": "system", "content": "Use grounded, professional output."},
                    {"role": "user", "content": "prompt"},
                ],
                "temperature": 0.2,
            },
        )

    def test_groq_is_used_after_openrouter_fails(self):
        groq_client = Mock()
        groq_client.chat.completions.create.return_value = SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content="Groq response"))]
        )
        groq_module = SimpleNamespace(Groq=Mock(return_value=groq_client))

        with (
            patch.dict(
                os.environ,
                {
                    "GEMINI_API_KEY": "",
                    "OPENROUTER_API_KEY": "openrouter-test-key",
                    "GROQ_API_KEY": "groq-test-key",
                },
            ),
            patch(
                "api.agents.llm_client.urlopen",
                side_effect=OSError("OpenRouter unavailable"),
            ),
            patch.dict("sys.modules", {"groq": groq_module}),
        ):
            response = generate_text("prompt", "fallback")

        self.assertEqual(response, "Groq response")

    def test_chat_request_accepts_profile_and_matched_scheme_context(self):
        request = ChatRequest(
            message="What are my next steps?",
            profile=UserProfile(occupation="Student"),
            matched_schemes=[],
            conversation_history=[
                {"role": "user", "content": "I am studying in Punjab."},
                {"role": "assistant", "content": "Your profile is noted."},
            ],
            preferred_language="ur",
        )

        self.assertEqual(request.profile.occupation, "Student")
        self.assertEqual(request.matched_schemes, [])
        self.assertEqual(len(request.conversation_history), 2)
        self.assertEqual(request.preferred_language, "ur")

    def test_analyze_and_chat_requests_default_to_english(self):
        analyze_request = AnalyzeRequest(profile=UserProfile(age=20))
        chat_request = ChatRequest(message="What should I check?")

        self.assertEqual(analyze_request.preferred_language, "en")
        self.assertEqual(chat_request.preferred_language, "en")

    def test_api_forwards_selected_language_to_agents(self):
        with (
            patch("api.index.load_schemes", return_value=([], "csv")),
            patch("api.index.match_schemes", return_value=[]),
            patch("api.index.collect_documents", return_value=[]) as collect_documents,
            patch("api.index.answer_chat", return_value="جواب") as answer_chat,
        ):
            with TestClient(app) as client:
                analyze_response = client.post(
                    "/api/analyze",
                    json={"profile": {}, "preferred_language": "ur"},
                )
                chat_response = client.post(
                    "/api/chat",
                    json={
                        "message": "اگلا قدم کیا ہے؟",
                        "profile": {},
                        "conversation_history": [
                            {"role": "user", "content": "میں پنجاب میں رہتا ہوں"}
                        ],
                        "preferred_language": "ur",
                    },
                )

        self.assertEqual(analyze_response.status_code, 200)
        self.assertEqual(chat_response.status_code, 200)
        collect_documents.assert_called_once_with([], "ur")
        self.assertEqual(answer_chat.call_args.args[3], "ur")
        self.assertEqual(
            answer_chat.call_args.args[4],
            [ChatTurn(role="user", content="میں پنجاب میں رہتا ہوں")],
        )

    def test_vercel_function_entrypoints_handle_prefixed_and_function_paths(self):
        with (
            patch("api.index.load_schemes", return_value=([], "csv")),
            patch("api.index.match_schemes", return_value=[]),
            patch("api.index.collect_documents", return_value=[]),
            patch("api.index.answer_chat", return_value="ok"),
            TestClient(vercel_analyze_app) as analyze_client,
            TestClient(vercel_chat_app) as chat_client,
        ):
            for path in ("/", "/api/analyze"):
                response = analyze_client.post(path, json={"profile": {}})
                self.assertEqual(response.status_code, 200, response.text)

            for path in ("/", "/api/chat"):
                response = chat_client.post(path, json={"message": "Test"})
                self.assertEqual(response.status_code, 200, response.text)

    def test_guidance_fallback_uses_selected_language_and_deadline_reminder(self):
        profile = UserProfile(province="Punjab")
        matches = match_schemes(profile, [
            Scheme(
                id="one",
                name="One",
                province="Punjab",
                official_url="https://example.org",
            )
        ])

        for language, reminder in guidance_agent.DEADLINE_REMINDERS.items():
            with self.subTest(language=language):
                with patch.object(
                    guidance_agent,
                    "generate_text",
                    side_effect=lambda _p, fallback, _system: fallback,
                ):
                    reply = guidance_agent.answer_chat(
                        "What next?",
                        profile,
                        matches,
                        language,
                    )
                self.assertIn(reminder, reply)
                if language == "en":
                    self.assertIn("strongest preliminary match", reply)
                elif language == "ur":
                    self.assertIn("آپ کی فراہم کردہ پروفائل", reply)

    def test_chat_fallback_uses_professional_sections_in_all_languages(self):
        matches = match_schemes(
            UserProfile(province="Punjab"),
            [Scheme(id="one", name="One", province="Punjab", official_url="https://example.org")],
        )

        for language, labels in guidance_agent._SECTION_LABELS.items():
            with self.subTest(language=language):
                with patch.object(
                    guidance_agent,
                    "generate_text",
                    side_effect=lambda _prompt, fallback, _system: fallback,
                ):
                    reply = guidance_agent.answer_chat(
                        "What next?",
                        UserProfile(province="Punjab"),
                        matches,
                        language,
                    )
                for label in labels:
                    self.assertIn(label, reply)

    def test_chat_keeps_direct_answers_without_summary_heading(self):
        matches = match_schemes(
            UserProfile(province="Punjab"),
            [Scheme(id="one", name="One", province="Punjab")],
        )
        reminder = guidance_agent.DEADLINE_REMINDERS["en"]
        model_reply = f"Summary\nHere is a direct answer.\n{reminder}\n{reminder}"
        with patch.object(guidance_agent, "generate_text", return_value=model_reply):
            reply = guidance_agent.answer_chat(
                "What next?",
                UserProfile(province="Punjab"),
                matches,
                "en",
            )

        self.assertTrue(reply.startswith("Here is a direct answer."))
        self.assertNotIn("Summary\n", reply)
        self.assertEqual(reply.count(reminder), 1)

    def test_chat_always_includes_official_deadline_reminder(self):
        matches = match_schemes(UserProfile(province="Punjab"), [
            Scheme(id="one", name="One", official_url="https://example.org")
        ])
        with patch.object(guidance_agent, "generate_text", return_value="Grounded answer."):
            reply = guidance_agent.answer_chat("What next?", UserProfile(province="Punjab"), matches)

        self.assertIn(guidance_agent.DEADLINE_REMINDER, reply)
        self.assertEqual(reply.count(guidance_agent.DEADLINE_REMINDER), 1)

    def test_csv_is_used_when_supabase_credentials_are_missing(self):
        with patch.dict(os.environ, {"SUPABASE_URL": "", "SUPABASE_KEY": "", "VERCEL": ""}):
            schemes, source = load_schemes()

        self.assertEqual(source, "csv")
        self.assertEqual(len(schemes), 4)

    def test_supabase_scheme_rows_are_used_when_configured(self):
        client = Mock()
        client.table.return_value.select.return_value.execute.return_value = SimpleNamespace(
            data=[{"id": "live-row", "name": "Database scheme"}]
        )

        with (
            patch.dict(
                os.environ,
                {
                    "SUPABASE_URL": "https://example.supabase.co",
                    "SUPABASE_KEY": "server-key",
                    "VERCEL": "",
                },
            ),
            patch("supabase.create_client", return_value=client),
        ):
            schemes, source = load_schemes()

        self.assertEqual(source, "supabase")
        self.assertEqual([scheme.name for scheme in schemes], ["Database scheme"])

    def test_production_requires_supabase_instead_of_using_csv(self):
        with patch.dict(os.environ, {"SUPABASE_URL": "", "SUPABASE_KEY": "", "VERCEL": "1"}):
            with self.assertRaisesRegex(SchemeSourceError, "CSV fallback is disabled"):
                load_schemes()

    def test_partial_supabase_configuration_does_not_use_csv(self):
        with patch.dict(os.environ, {"SUPABASE_URL": "https://example.supabase.co", "SUPABASE_KEY": "", "VERCEL": ""}):
            with self.assertRaisesRegex(SchemeSourceError, "Both SUPABASE_URL and SUPABASE_KEY"):
                load_schemes()


if __name__ == "__main__":
    unittest.main()
