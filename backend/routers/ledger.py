"""Tamper-evident SHA-256 audit ledger endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.services.auth import require_roles
from backend.services.ledger import reset_ledger, simulate_tamper, verify_ledger

router = APIRouter(prefix="/api/ledger", tags=["ledger"])


class TamperRequest(BaseModel):
    block_index: int | None = None


class VerifyLedgerRequest(BaseModel):
    anchored_hash: str | None = None


@router.get("")
def get_ledger() -> dict[str, Any]:
    """Return all hash-chain blocks and current integrity status."""
    return verify_ledger()


@router.post("/verify")
def post_verify_ledger(payload: VerifyLedgerRequest | None = None) -> dict[str, Any]:
    """Recompute every SHA-256 hash sequentially from genesis block and check optional anchored hash."""
    anchored = payload.anchored_hash if payload else None
    return verify_ledger(anchored_hash=anchored)


@router.post("/simulate-tamper")
def post_simulate_tamper(
    payload: TamperRequest | None = None,
    _user: dict[str, Any] = Depends(require_roles(["verifier_buyer"])),
) -> dict[str, Any]:
    """Modify one historical payload directly in SQLite without re-signing (Verifier / Buyer only)."""
    try:
        idx = payload.block_index if payload else None
        return simulate_tamper(block_index=idx)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/reset")
def post_reset_ledger(
    _user: dict[str, Any] = Depends(require_roles(["verifier_buyer"])),
) -> dict[str, Any]:
    """Restore the clean, valid SHA-256 hash chain (Verifier / Buyer only)."""
    return reset_ledger()
