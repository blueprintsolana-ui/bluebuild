from __future__ import annotations

import os
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from apps.api import auth, bluebuild_sharing as sharing


GUEST_TOKEN = "bbguest_" + "ab" * 24


class DesignSharingTests(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = sharing._SQLiteSharingStore(os.path.join(folder.name, "sharing.db"))
        self.project = SimpleNamespace(
            project_id="p1", owner_user_id="user_1", visibility="private", status="active", title="Lamp", prompt="a lamp"
        )
        self.order: list[str] = []

        def set_visibility(project_id: str, owner: str, visibility: str) -> bool:
            self.order.append(visibility)
            self.project.visibility = visibility
            return True

        for target, value in (
            ("store", lambda: self.store),
            ("_owned_project", lambda project_id, user: self.project),
            ("set_design_visibility", set_visibility),
        ):
            patcher = patch.object(sharing, target, side_effect=value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.app = FastAPI()
        self.app.include_router(sharing.router)
        self.account = auth.UserContext(
            provider="clerk", subject="user_1", owner_user_id="user_1", is_authenticated=True, is_admin=False
        )
        self.app.dependency_overrides[auth.require_user_context] = lambda: self.account
        self.app.dependency_overrides[auth.require_user_or_guest_context] = lambda: self.account
        self.client = TestClient(self.app)

    def test_new_design_is_private_and_undecided(self) -> None:
        self.assertEqual(
            {"visibility": "private", "decided": False, "consider_funding": False},
            self.client.get("/bluebuild/sharing/p1").json(),
        )

    def test_public_choice_with_funding_interest_is_saved(self) -> None:
        response = self.client.put("/bluebuild/sharing/p1", json={"visibility": "public", "consider_funding": True})
        self.assertEqual(200, response.status_code)
        self.assertEqual(
            {"visibility": "public", "decided": True, "consider_funding": True},
            self.client.get("/bluebuild/sharing/p1").json(),
        )

    def test_private_designs_are_never_considered_for_funding(self) -> None:
        self.client.put("/bluebuild/sharing/p1", json={"visibility": "public", "consider_funding": True})
        body = self.client.put("/bluebuild/sharing/p1", json={"visibility": "private", "consider_funding": True}).json()
        self.assertFalse(body["consider_funding"])
        self.assertEqual([], self.store.funding())

    def test_a_failed_save_never_makes_a_design_public(self) -> None:
        with patch.object(self.store, "save", side_effect=RuntimeError("no table")):
            response = self.client.put("/bluebuild/sharing/p1", json={"visibility": "public"})
        self.assertEqual(503, response.status_code)
        self.assertEqual([], self.order)

    def test_guests_cannot_publish(self) -> None:
        self.app.dependency_overrides.clear()
        with patch.object(auth, "deployed_auth_required", return_value=True):
            response = self.client.put(
                "/bluebuild/sharing/p1",
                json={"visibility": "public"},
                headers={"Authorization": f"Bearer {GUEST_TOKEN}"},
            )
        self.assertEqual(401, response.status_code)
        self.assertEqual([], self.order)

    def test_funding_list_is_admin_only_and_skips_hidden_designs(self) -> None:
        self.client.put("/bluebuild/sharing/p1", json={"visibility": "public", "consider_funding": True})
        self.assertEqual(403, self._funding_status())
        self.account = auth.UserContext(
            provider="clerk", subject="admin", owner_user_id="admin", is_authenticated=True, is_admin=True
        )
        self.app.dependency_overrides[auth.require_admin_user_context] = lambda: self.account
        with patch("forma_core.database.get_project_identity", return_value=vars(self.project)):
            self.assertEqual(["Lamp"], [item["title"] for item in self.client.get("/bluebuild/funding").json()["items"]])
            self.project.visibility = "private"
            self.assertEqual([], self.client.get("/bluebuild/funding").json()["items"])

    def _funding_status(self) -> int:
        async def account(_request: object) -> auth.UserContext:
            return self.account

        with patch.object(auth, "require_user_context", side_effect=account):
            return self.client.get("/bluebuild/funding").status_code


if __name__ == "__main__":
    unittest.main()
