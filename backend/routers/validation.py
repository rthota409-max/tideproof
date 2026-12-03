"""Synthetic validation stress-test endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from backend.services.validation import get_cached_validation_summary, run_validation_suite

router = APIRouter(prefix="/api/validation", tags=["validation"])


@router.get("/summary")
def get_validation_summary() -> dict[str, Any]:
    """Return cached synthetic stress-test metrics and confusion matrix."""
    return get_cached_validation_summary()


@router.post("/run")
def post_run_validation() -> dict[str, Any]:
    """Re-run TideProof's Python detectors against the synthetic ground-truth suite."""
    return run_validation_suite()
