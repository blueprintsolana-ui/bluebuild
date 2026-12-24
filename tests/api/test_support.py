from __future__ import annotations

import os
import tempfile
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from apps.api import auth, bluebuild_support as support


def account(user_id: str | None, admin: bool = False) -> auth.UserContext:
    return auth.UserContext(
        provider="clerk", subject=user_id, owner_user_id=user_id, is_authenticated=bool(user_id), is_admin=admin
    )


class SupportTests(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        store = support._SQLiteSupportStore(os.path.join(folder.name, "support.db"))
        patcher = patch.object(support, "store", return_value=store)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.app = FastAPI()
        self.app.include_router(support.router)
        self.user = account(None)
        self.app.dependency_overrides[auth.optional_user_context] = lambda: self.user
        self.client = TestClient(self.app)

    def send(self, **values: str):
        body = {"category": "bug", "message": "The 3D model never loads.", **values}
        return self.client.post("/bluebuild/support", json=body)

    def as_admin(self) -> None:
        self.app.dependency_overrides[auth.require_admin_user_context] = lambda: account("admin", True)

    def test_anyone_can_send_and_an_admin_can_sort_it_out(self) -> None:
        self.assertEqual(200, self.send().status_code)
        self.user = account("user_1")
        self.assertEqual(200, self.send(category="coin", contact="@me on X").status_code)
        self.as_admin()
        newest, oldest = self.client.get("/bluebuild/support").json()["items"]
        self.assertEqual(("coin", "@me on X", "user_1", "open"), tuple(newest[k] for k in ("category", "contact", "owner_user_id", "status")))
        self.assertIsNone(oldest["owner_user_id"])
        self.assertNotIn("sender_hash", newest)

        self.assertEqual(200, self.client.patch(f"/bluebuild/support/{newest['id']}", json={"status": "done"}).status_code)
        items = self.client.get("/bluebuild/support").json()["items"]
        self.assertEqual([("bug", "open"), ("coin", "done")], [(item["category"], item["status"]) for item in items])
        missing = "00000000-0000-4000-8000-000000000000"
        self.assertEqual(404, self.client.patch(f"/bluebuild/support/{missing}", json={"status": "done"}).status_code)

    def test_only_admins_can_read_or_change_messages(self) -> None:
        async def signed_in(_request: object) -> auth.UserContext:
            return account("user_1")

        path = "/bluebuild/support"
        with patch.object(auth, "require_user_context", side_effect=signed_in):
            self.assertEqual(403, self.client.get(path).status_code)
            self.assertEqual(403, self.client.patch(f"{path}/00000000-0000-4000-8000-000000000000", json={"status": "done"}).status_code)

    def test_bad_messages_bots_and_floods_are_stopped(self) -> None:
        self.assertEqual(422, self.send(message="  hi  ").status_code)
        self.assertEqual(422, self.send(category="nonsense").status_code)
        self.assertEqual(422, self.send(category="privacy").status_code)
        self.assertEqual(200, self.send(website="https://spam.example").status_code)
        self.as_admin()
        self.assertEqual([], self.client.get("/bluebuild/support").json()["items"])
        codes = [self.send().status_code for _ in range(support.MAX_PER_DAY + 1)]
        self.assertEqual([200] * support.MAX_PER_DAY + [429], codes)


if __name__ == "__main__":
    unittest.main()
