from __future__ import annotations

import asyncio
import unittest
from typing import Any, Dict, List, Optional
from unittest.mock import patch

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from starlette.requests import Request

from apps.api import auth, bluebuild_guests, bluebuild_tiers as tiers


GUEST_TOKEN = "bbguest_" + "ab" * 24


def _request(token: Optional[str] = None) -> Request:
    headers = [(b"authorization", f"Bearer {token}".encode())] if token else []
    return Request({"type": "http", "method": "POST", "path": "/generate", "headers": headers, "client": ("1.2.3.4", 1)})


class GuestIdentityTests(unittest.TestCase):
    def test_guest_token_maps_to_a_hashed_owner_id(self) -> None:
        owner = auth.guest_owner_id(GUEST_TOKEN)
        self.assertRegex(owner or "", r"^guest_[0-9a-f]{32}$")
        self.assertNotIn(GUEST_TOKEN, owner or "")
        self.assertEqual(owner, auth.guest_owner_id(GUEST_TOKEN))

    def test_other_tokens_are_not_guests(self) -> None:
        for token in (None, "", "bbguest_short", "eyJhbGciOiJSUzI1NiJ9.x.y", "bbguest_" + "a" * 20 + "!" * 12):
            self.assertIsNone(auth.guest_owner_id(token), token)

    def test_guests_can_make_designs_but_not_use_account_features(self) -> None:
        with patch.object(auth, "deployed_auth_required", return_value=True):
            context = asyncio.run(auth.optional_user_context(_request(GUEST_TOKEN)))
            self.assertTrue(auth.is_guest(context))
            self.assertTrue(context.is_authenticated)
            self.assertFalse(context.is_admin)
            self.assertEqual(auth.guest_owner_id(GUEST_TOKEN), context.owner_user_id)

            guest = asyncio.run(auth.require_user_or_guest_context(_request(GUEST_TOKEN)))
            self.assertEqual(context.owner_user_id, guest.owner_user_id)
            with self.assertRaises(HTTPException) as denied:
                asyncio.run(auth.require_user_context(_request(GUEST_TOKEN)))
            self.assertEqual(401, denied.exception.status_code)

    def test_anonymous_visitors_still_need_a_guest_token(self) -> None:
        with patch.object(auth, "deployed_auth_required", return_value=True):
            with self.assertRaises(HTTPException):
                asyncio.run(auth.require_user_or_guest_context(_request()))


class _FakeStore:
    def __init__(self, blocked: Optional[str] = None) -> None:
        self.blocked = blocked
        self.consumed: List[List[str]] = []

    def consume(self, day: Any, subjects: List[str], limits: List[int]) -> Optional[str]:
        self.consumed.append(subjects)
        return self.blocked

    def refund(self, day: Any, subjects: List[str]) -> None:
        pass


def _quota_app() -> TestClient:
    app = FastAPI()
    app.add_middleware(tiers.BluebuildQuotaMiddleware)

    @app.post("/generate")
    def generate() -> Dict[str, bool]:
        return {"ok": True}

    return TestClient(app)


class GuestQuotaTests(unittest.TestCase):
    def test_guests_are_limited_even_when_gating_is_off(self) -> None:
        store = _FakeStore(blocked=None)
        with patch.object(auth, "deployed_auth_required", return_value=True), patch.object(
            tiers, "gating_enabled", return_value=False
        ), patch.object(tiers, "store", return_value=store), patch.object(tiers, "wallet_for_user") as wallet_lookup:
            response = _quota_app().post("/generate", headers={"Authorization": f"Bearer {GUEST_TOKEN}"})

        self.assertEqual(200, response.status_code)
        wallet_lookup.assert_not_called()
        subjects = store.consumed[0]
        self.assertIn("free", subjects)
        self.assertIn(f"user:{auth.guest_owner_id(GUEST_TOKEN)}", subjects)
        self.assertTrue(any(subject.startswith("ip:") for subject in subjects))

    def test_a_guest_over_the_limit_is_told_to_sign_in(self) -> None:
        owner = auth.guest_owner_id(GUEST_TOKEN)
        store = _FakeStore(blocked=f"user:{owner}")
        with patch.object(auth, "deployed_auth_required", return_value=True), patch.object(
            tiers, "gating_enabled", return_value=True
        ), patch.object(tiers, "store", return_value=store):
            response = _quota_app().post("/generate", headers={"Authorization": f"Bearer {GUEST_TOKEN}"})

        self.assertEqual(429, response.status_code)
        message = response.json()["detail"]["message"]
        self.assertIn("5 free designs", message)
        self.assertIn("Sign in", message)

    def test_signed_out_requests_without_a_token_skip_the_quota(self) -> None:
        store = _FakeStore()
        with patch.object(auth, "deployed_auth_required", return_value=True), patch.object(
            tiers, "gating_enabled", return_value=True
        ), patch.object(tiers, "store", return_value=store):
            _quota_app().post("/generate")
        self.assertEqual([], store.consumed)


class GuestClaimTests(unittest.TestCase):
    def _client(self) -> TestClient:
        app = FastAPI()
        app.include_router(bluebuild_guests.router)
        account = auth.UserContext(
            provider="clerk", subject="user_123", owner_user_id="user_123", is_authenticated=True, is_admin=False
        )
        app.dependency_overrides[auth.require_user_context] = lambda: account
        return TestClient(app)

    def test_claim_moves_the_guest_designs_to_the_account(self) -> None:
        with patch.object(bluebuild_guests, "claim_guest_designs", return_value=2) as claim:
            response = self._client().post("/bluebuild/claim-guest", json={"guest_token": GUEST_TOKEN})
        self.assertEqual(200, response.status_code)
        self.assertEqual({"moved": 2}, response.json())
        claim.assert_called_once_with(auth.guest_owner_id(GUEST_TOKEN), "user_123")

    def test_claim_rejects_tokens_that_are_not_guest_tokens(self) -> None:
        with patch.object(bluebuild_guests, "claim_guest_designs") as claim:
            response = self._client().post("/bluebuild/claim-guest", json={"guest_token": "user_456"})
        self.assertEqual(400, response.status_code)
        claim.assert_not_called()


if __name__ == "__main__":
    unittest.main()
