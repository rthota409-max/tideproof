"""Audit prioritization endpoint."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from backend.models.schemas import AuditPrioritizeRequest
from backend.services.audit import prioritize_audits
from backend.services.evaluator import evaluate_all_claims

router = APIRouter(prefix="/api/audit", tags=["audit"])


@router.post("/prioritize")
def prioritize_audit_queue(payload: AuditPrioritizeRequest) -> dict[str, Any]:
    """Rank eligible claims under an auditor's inspection budget."""
    evaluated = evaluate_all_claims()
    filters_dict = payload.filters.model_dump() if payload.filters else None
    return prioritize_audits(
        evaluated_claims=evaluated,
        budget_count=payload.budget_count,
        filters=filters_dict,
    )
