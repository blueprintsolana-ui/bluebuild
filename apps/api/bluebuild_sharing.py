"""Bluebuild: the "public or private?" choice for a finished design.

New designs start private. When one is finished its owner chooses whether to
show it in Community, and can tick a box to have a public design considered for
funding. The tick box is only an expression of interest: nothing is promised,
and only admins can see the list. Guests keep designs private until they sign in.
"""

from __future__ import annotations

import datetime as dt
import logging
import os
import sqlite3
from contextlib import closing
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from apps.api.auth import (
    UserContext,
    is_guest,
    require_admin_user_context,
    require_user_context,
    require_user_or_guest_context,
)


logger = logging.getLogger(__name__)

router = APIRouter()

TABLE = "bluebuild_design_sharing"


class SharingRequest(BaseModel):
    visibility: Literal["public", "private"]
    consider_funding: bool = False


class _SupabaseSharingStore:
    def __init__(self, client: Any) -> None:
        self.client = client

    def get(self, project_id: str) -> Optional[Dict[str, Any]]:
        rows = self.client.table(TABLE).select("*").eq("project_id", project_id).limit(1).execute().data or []
        return rows[0] if rows else None

    def save(self, row: Dict[str, Any]) -> None:
        self.client.table(TABLE).upsert(row, on_conflict="project_id").execute()

    def funding(self) -> List[Dict[str, Any]]:
        return (
            self.client.table(TABLE).select("*").eq("consider_funding", True)
            .order("decided_at", desc=True).limit(500).execute().data
            or []
        )


class _SQLiteSharingStore:
    """Local development only."""

    def __init__(self, path: str) -> None:
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        self.path = path
        with closing(self._connect()) as db, db:
            db.execute(
                f"create table if not exists {TABLE} (project_id text primary key, owner_user_id text not null, "
                "visibility text not null, consider_funding integer not null, decided_at text not null)"
            )

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=10)
        connection.row_factory = sqlite3.Row
        return connection

    @staticmethod
    def _row(row: sqlite3.Row) -> Dict[str, Any]:
        return {**dict(row), "consider_funding": bool(row["consider_funding"])}

    def get(self, project_id: str) -> Optional[Dict[str, Any]]:
        with closing(self._connect()) as db:
            row = db.execute(f"select * from {TABLE} where project_id=?", (project_id,)).fetchone()
        return self._row(row) if row else None

    def save(self, row: Dict[str, Any]) -> None:
        with closing(self._connect()) as db, db:
            db.execute(
                f"insert or replace into {TABLE} (project_id, owner_user_id, visibility, consider_funding, decided_at) "
                "values (?, ?, ?, ?, ?)",
                (row["project_id"], row["owner_user_id"], row["visibility"], int(row["consider_funding"]), row["decided_at"]),
            )

    def funding(self) -> List[Dict[str, Any]]:
        with closing(self._connect()) as db:
            rows = db.execute(
                f"select * from {TABLE} where consider_funding=1 order by decided_at desc limit 500"
            ).fetchall()
        return [self._row(row) for row in rows]


def store() -> Any:
    from forma_core import database

    if database.DATABASE_BACKEND == "supabase":
        return _SupabaseSharingStore(database.get_supabase_client())
    return _SQLiteSharingStore(os.path.join(".forma", "sharing.db"))


def _owned_project(project_id: str, user: UserContext) -> Any:
    from apps.api.main import _resolve_project_owner

    return _resolve_project_owner(project_id, user)


def _field(record: Any, name: str) -> Any:
    return record.get(name) if isinstance(record, dict) else getattr(record, name, None)


def set_design_visibility(project_id: str, owner_user_id: str, visibility: str) -> bool:
    """Change both saved copies of a design's visibility, so neither can expose a private one."""
    from forma_core import database

    updated = database.update_project_identity(project_id, owner_user_id, visibility=visibility)
    copied = database.update_generated_project_metadata(project_id, owner_user_id=owner_user_id, visibility=visibility)
    return updated or copied


def read_sharing(project_id: str, user: UserContext) -> Dict[str, Any]:
    project = _owned_project(project_id, user)
    visibility = "private" if _field(project, "visibility") == "private" else "public"
    # A guest's choice lives in their browser; there is no account to save it to.
    saved = None if is_guest(user) else store().get(_field(project, "project_id") or project_id)
    if saved and saved.get("owner_user_id") != user.owner_user_id:
        saved = None
    return {
        "visibility": visibility,
        "decided": bool(saved),
        "consider_funding": bool(saved and saved.get("consider_funding") and visibility == "public"),
    }


def save_sharing(project_id: str, user: UserContext, request: SharingRequest) -> Dict[str, Any]:
    project = _owned_project(project_id, user)
    project_id = _field(project, "project_id") or project_id
    owner = str(user.owner_user_id)
    consider_funding = request.consider_funding and request.visibility == "public"
    row = {
        "project_id": project_id,
        "owner_user_id": owner,
        "visibility": request.visibility,
        "consider_funding": consider_funding,
        "decided_at": dt.datetime.now(dt.timezone.utc).isoformat(),
    }
    if request.visibility == "private":
        # Hide the design first: if saving the choice fails, it is still hidden.
        if not set_design_visibility(project_id, owner, "private"):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
        store().save(row)
    else:
        store().save(row)
        if not set_design_visibility(project_id, owner, "public"):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    return {"visibility": request.visibility, "decided": True, "consider_funding": consider_funding}


def funding_list() -> List[Dict[str, Any]]:
    from forma_core import database

    items = []
    for row in store().funding():
        identity = database.get_project_identity(row["project_id"])
        if not identity or _field(identity, "visibility") != "public" or _field(identity, "status") not in (None, "active"):
            continue
        if _field(identity, "owner_user_id") != row["owner_user_id"]:
            continue
        items.append({
            "project_id": row["project_id"],
            "title": _field(identity, "title") or "Untitled project",
            "prompt": _field(identity, "prompt") or "",
            "owner_user_id": row["owner_user_id"],
            "decided_at": row["decided_at"],
        })
    return items


async def _run(action: Any, *args: Any) -> Any:
    try:
        return await run_in_threadpool(action, *args)
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Design sharing request failed")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Sharing settings aren't available right now. Please try again.",
        ) from exc


@router.get("/bluebuild/sharing/{project_id}")
async def get_sharing(project_id: str, user: UserContext = Depends(require_user_or_guest_context)) -> Dict[str, Any]:
    return await _run(read_sharing, project_id, user)


@router.put("/bluebuild/sharing/{project_id}")
async def put_sharing(
    project_id: str, body: SharingRequest, user: UserContext = Depends(require_user_context)
) -> Dict[str, Any]:
    return await _run(save_sharing, project_id, user, body)


@router.get("/bluebuild/funding")
async def get_funding(_user: UserContext = Depends(require_admin_user_context)) -> Dict[str, Any]:
    return {"items": await _run(funding_list)}
