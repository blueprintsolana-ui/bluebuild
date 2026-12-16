"""Bluebuild: move a guest's designs into their account when they sign in.

Visitors can make designs without signing in. Their browser keeps a random
guest token, and the designs are owned by a hash of it (see apps.api.auth).
Launching a coin needs a real account, so after signing in the website sends
the guest token here once and the designs move to the signed-in account.
"""

from __future__ import annotations

import logging
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from apps.api.auth import UserContext, guest_owner_id, require_user_context
from forma_core.project_list_cache import invalidate_project_lists


logger = logging.getLogger(__name__)

router = APIRouter()


class GuestClaimRequest(BaseModel):
    guest_token: str = Field(min_length=1, max_length=128)


def claim_guest_designs(guest_owner: str, owner_user_id: str) -> int:
    """Give every guest-owned design, chat and record to the account. Returns designs moved."""
    from forma_core import database

    if database.DATABASE_BACKEND != "supabase":
        return 0  # guests only exist on the hosted site
    result = database.get_supabase_client().rpc(
        "bluebuild_claim_guest", {"p_guest": guest_owner, "p_owner": owner_user_id}
    ).execute()
    invalidate_project_lists()
    return int(result.data or 0)


@router.post("/bluebuild/claim-guest")
async def claim_guest_endpoint(
    body: GuestClaimRequest, user: UserContext = Depends(require_user_context)
) -> Dict[str, Any]:
    guest_owner = guest_owner_id(body.guest_token)
    if not guest_owner or not user.owner_user_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="That guest session isn't valid.")
    try:
        moved = await run_in_threadpool(claim_guest_designs, guest_owner, user.owner_user_id)
    except Exception as exc:
        logger.exception("Moving guest designs into account %s failed", user.owner_user_id)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Your guest designs couldn't be moved into your account right now.",
        ) from exc
    return {"moved": moved}
