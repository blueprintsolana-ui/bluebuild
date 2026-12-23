from __future__ import annotations

import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

from apps.api.bluebuild_sharing import set_design_visibility
from forma_core import database
from forma_core.persistence.providers import create_sqlite_provider
from forma_core.persistence.repositories import SqlAlchemyRepository


class DesignVisibilityTests(unittest.TestCase):
    """New designs are private until the owner shares them, and later saves keep that choice."""

    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(folder.cleanup)
        provider = create_sqlite_provider(
            source="test design visibility",
            url=f"sqlite:///{(Path(folder.name) / 'visibility.db').as_posix()}",
            import_legacy_jobs=False,
        )
        provider.initialize()
        self.addCleanup(provider.dispose)
        patcher = patch.object(database, "_DATABASE_REPOSITORY", SqlAlchemyRepository(provider.session_factory))
        patcher.start()
        self.addCleanup(patcher.stop)
        self.project_id = str(uuid.uuid4())

    def _start(self) -> None:
        database.ensure_chat_project(self.project_id, "user-a", prompt="a lamp")

    def _save(self) -> None:
        visibility = database.get_project_identity(self.project_id)["visibility"]
        database.save_generated_project(
            project_id=self.project_id,
            title="Lamp",
            prompt="a lamp",
            hardware_ir={"overview": {"title": "Lamp", "description": "A lamp", "difficulty": "Beginner", "category": "Home"}},
            created_at="2026-12-23T00:00:00Z",
            owner_user_id="user-a",
            visibility=visibility,
        )

    def _visibility(self) -> tuple[str, str]:
        return (
            database.get_project_identity(self.project_id)["visibility"],
            database.get_generated_project(self.project_id).visibility,
        )

    def test_new_design_is_private_and_sharing_survives_later_saves(self) -> None:
        self._start()
        self._save()
        self.assertEqual(("private", "private"), self._visibility())
        self.assertFalse(set_design_visibility(self.project_id, "user-b", "public"))
        self.assertEqual(("private", "private"), self._visibility())

        self.assertTrue(set_design_visibility(self.project_id, "user-a", "public"))
        self._start()
        self.assertEqual(("public", "public"), self._visibility())

        self.assertTrue(set_design_visibility(self.project_id, "user-a", "private"))
        self.assertEqual(("private", "private"), self._visibility())


if __name__ == "__main__":
    unittest.main()
