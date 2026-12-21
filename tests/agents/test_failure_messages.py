from __future__ import annotations

import unittest
from unittest.mock import patch

from forma_core import debug
from forma_core.agents.failure_messages import generation_failure_message, known_image_failure_message


def _response(message: str, stage_id: str = "web_architect") -> dict:
    return {
        "project_ir": {
            "assembly_metadata": {
                "generation_stage_failures": [
                    {"stage_id": "web_component_sourcing", "status": "blocked", "error": {"message": "dependency failed"}},
                    {"stage_id": stage_id, "status": "failed", "error": {"message": message}},
                ]
            }
        }
    }


class GenerationFailureMessageTests(unittest.TestCase):
    def test_known_provider_problems_are_explained_plainly(self) -> None:
        cases = {
            "Your credit balance is too low to access the Anthropic API.": "out of credit",
            "anthropic request failed with HTTP 429: rate_limit_error": "busy",
            "HTTP 529: Overloaded": "overloaded",
            "Request timed out after 120s": "too long",
            "HTTP 401: invalid x-api-key": "isn't set up correctly",
        }
        for provider_error, expected in cases.items():
            with self.subTest(provider_error=provider_error):
                message = generation_failure_message(_response(provider_error))
                self.assertIn(expected, message)
                self.assertNotIn("HTTP", message)

    def test_unknown_problems_name_the_failed_step(self) -> None:
        self.assertEqual(
            "This design couldn't be made because the planning step failed. Please try again.",
            generation_failure_message(_response("something unexpected")),
        )

    def test_missing_details_still_give_a_message(self) -> None:
        self.assertEqual(
            "This design couldn't be made because a required step failed. Please try again.",
            generation_failure_message({}),
        )


class ImageFailureMessageTests(unittest.TestCase):
    def test_known_image_problems_are_explained_plainly(self) -> None:
        cases = {
            'HTTP 429: {"error": {"code": "insufficient_quota"}}': "out of credit",
            'HTTP 400: {"error": {"code": "billing_hard_limit_reached"}}': "out of credit",
            'HTTP 401: {"error": {"code": "invalid_api_key"}}': "key isn't working",
            "HTTP 403: Your organization must be verified to use the model": "needs to be verified",
            'HTTP 400: {"error": {"code": "moderation_blocked"}}': "safety filter",
            "openai image request failed: timed out": "too long",
        }
        for provider_error, expected in cases.items():
            with self.subTest(provider_error=provider_error):
                self.assertIn(expected, known_image_failure_message(provider_error) or "")

    def test_unknown_image_problems_have_no_explanation(self) -> None:
        self.assertIsNone(known_image_failure_message("provider exploded"))


class RuntimeErrorMessageTests(unittest.TestCase):
    def test_raw_provider_key_errors_are_not_shown_to_people(self) -> None:
        raw = (
            "Production LLM preflight failed for model provider/configured model: model provider request failed "
            'with HTTP 401: {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}'
        )
        with patch.object(debug, "forma_dev_mode_enabled", return_value=False):
            message = debug.runtime_safe_error_message(raw)
        self.assertNotIn("x-api-key", message)
        self.assertIn("isn't set up correctly", message)

    def test_other_errors_keep_their_text(self) -> None:
        with patch.object(debug, "forma_dev_mode_enabled", return_value=False):
            self.assertEqual("Prompt too vague.", debug.runtime_safe_error_message("Prompt too vague."))


if __name__ == "__main__":
    unittest.main()
