"""Bluebuild: the support form and the admin inbox behind it.

Anyone can send a message, signed in or not, because "I can't sign in" is a
support question too. Only admins can read messages or mark them done.
"""

from __future__ import annotations

import datetime as dt
import logging
import os
import sqlite3
import uuid
from contextlib import closing
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field, field_validator
from starlette.concurrency import run_in_threadpool

from apps.api.auth import UserContext, optional_user_context, require_admin_user_context
from apps.api.bluebuild_tiers import _client_ip_hash


logger = logging.getLogger(__name__)

router = APIRouter()

TABLE = "bluebuild_support_messages"
MAX_PER_DAY = 5
# These can't be handled without a way to answer.
NEEDS_CONTACT = {"privacy", "copyright"}
FIELDS = ("id", "category", "message", "contact", "link", "owner_user_id", "sender_hash", "status", "created_at")


class SupportRequest(BaseModel):
    category: Literal["help", "coin", "bug", "privacy", "copyright", "safety", "security", "other"]
    message: str = Field(max_length=4000)
    contact: str = Field(default="", max_length=200)
    link: str = Field(default="", max_length=300)
    # Hidden on the page, so only bots fill it in.
    website: str = Field(default="", max_length=300)

    @field_validator("message", "contact", "link")
    @classmethod
    def _clean(cls, value: str) -> str:
        return value.replace("\x00", "").strip()


class StatusRequest(BaseModel):
    status: Literal["open", "done"]


class _SupabaseSupportStore:
    def __init__(self, client: Any) -> None:
        self.client = client

    def add(self, row: Dict[str, Any]) -> None:
        self.client.table(TABLE).insert(row).execute()

    def sent_since(self, sender_hash: str, since: str) -> int:
        return len(
            self.client.table(TABLE).select("id").eq("sender_hash", sender_hash).gte("created_at", since)
            .limit(MAX_PER_DAY).execute().data
            or []
        )

    def list(self, state: str, limit: int) -> List[Dict[str, Any]]:
        return (
            self.client.table(TABLE).select("*").eq("status", state)
            .order("created_at", desc=True).limit(limit).execute().data
            or []
        )

    def set_status(self, message_id: str, state: str) -> bool:
        return bool(self.client.table(TABLE).update({"status": state}).eq("id", message_id).execute().data)


class _SQLiteSupportStore:
    """Local development only."""

    def __init__(self, path: str) -> None:
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        self.path = path
        with closing(self._connect()) as db, db:
            db.execute(f"create table if not exists {TABLE} ({', '.join(f'{field} text' for field in FIELDS)})")

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=10)
        connection.row_factory = sqlite3.Row
        return connection

    def add(self, row: Dict[str, Any]) -> None:
        with closing(self._connect()) as db, db:
            db.execute(
                f"insert into {TABLE} ({', '.join(FIELDS)}) values ({', '.join('?' for _ in FIELDS)})",
                [row[field] for field in FIELDS],
            )

    def sent_since(self, sender_hash: str, since: str) -> int:
        with closing(self._connect()) as db:
            return db.execute(
                f"select count(*) from {TABLE} where sender_hash=? and created_at>=?", (sender_hash, since)
            ).fetchone()[0]

    def list(self, state: str, limit: int) -> List[Dict[str, Any]]:
        with closing(self._connect()) as db:
            rows = db.execute(
                f"select * from {TABLE} where status=? order by created_at desc limit ?", (state, limit)
            ).fetchall()
        return [dict(row) for row in rows]

    def set_status(self, message_id: str, state: str) -> bool:
        with closing(self._connect()) as db, db:
            return db.execute(f"update {TABLE} set status=? where id=?", (state, message_id)).rowcount > 0


def store() -> Any:
    from forma_core import database

    if database.DATABASE_BACKEND == "supabase":
        return _SupabaseSupportStore(database.get_supabase_client())
    return _SQLiteSupportStore(os.path.join(".forma", "support.db"))


def send_message(body: SupportRequest, owner_user_id: Optional[str], sender_hash: str) -> Dict[str, Any]:
    if len(body.message) < 10:
        raise HTTPException(status_code=422, detail="Please write a little more so we can help.")
    if body.category in NEEDS_CONTACT and not body.contact:
        raise HTTPException(status_code=422, detail="Please add a way to reach you, so we can answer this request.")
    if body.website:
        return {"sent": True}
    now = dt.datetime.now(dt.timezone.utc)
    messages = store()
    if messages.sent_since(sender_hash, (now - dt.timedelta(days=1)).isoformat()) >= MAX_PER_DAY:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="You've sent several messages today. Please try again tomorrow.",
        )
    messages.add({
        "id": str(uuid.uuid4()),
        "category": body.category,
        "message": body.message,
        "contact": body.contact,
        "link": body.link,
        "owner_user_id": owner_user_id,
        "sender_hash": sender_hash,
        "status": "open",
        "created_at": now.isoformat(),
    })
    return {"sent": True}


def inbox() -> List[Dict[str, Any]]:
    messages = store()
    rows = messages.list("open", 500) + messages.list("done", 100)
    return [{key: value for key, value in row.items() if key != "sender_hash"} for row in rows]


def set_status(message_id: str, state: str) -> Dict[str, Any]:
    if not store().set_status(message_id, state):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found.")
    return {"id": message_id, "status": state}


async def _run(action: Any, *args: Any) -> Any:
    try:
        return await run_in_threadpool(action, *args)
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Support request failed")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Support messages aren't available right now. Please try again in a few minutes.",
        ) from exc


@router.post("/bluebuild/support")
async def post_support(
    body: SupportRequest, request: Request, user: UserContext = Depends(optional_user_context)
) -> Dict[str, Any]:
    owner = str(user.owner_user_id) if user.is_authenticated and user.owner_user_id else None
    return await _run(send_message, body, owner, _client_ip_hash(request))


@router.get("/bluebuild/support")
async def get_support(_user: UserContext = Depends(require_admin_user_context)) -> Dict[str, Any]:
    return {"items": await _run(inbox)}


@router.patch("/bluebuild/support/{message_id}")
async def patch_support(
    message_id: uuid.UUID, body: StatusRequest, _user: UserContext = Depends(require_admin_user_context)
) -> Dict[str, Any]:
    return await _run(set_status, str(message_id), body.status)
