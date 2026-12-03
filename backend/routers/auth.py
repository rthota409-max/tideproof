"""Authentication endpoints for local offline JWT login, registration, and profile lookup."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from backend.services.auth import (
    authenticate_user,
    create_access_token,
    get_current_user,
    register_user,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1)
    password: str = Field(..., min_length=1)


class RegisterRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=40)
    password: str = Field(..., min_length=6, max_length=128)
    display_name: str = Field(..., min_length=2, max_length=80)
    organization: str = Field(..., min_length=2, max_length=100)
    role: Literal["community_user", "verifier_buyer"]


@router.post("/login")
def login(payload: LoginRequest) -> dict[str, Any]:
    """Authenticate against local SQLite users and return a signed HS256 JWT."""
    user = authenticate_user(payload.username, payload.password)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
        )
    token = create_access_token(user)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": user,
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest) -> dict[str, Any]:
    """Register a new Community User or Verifier / Buyer account and issue JWT."""
    user = register_user(
        username=payload.username,
        password=payload.password,
        display_name=payload.display_name,
        organization=payload.organization,
        role=payload.role,
    )
    token = create_access_token(user)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": user,
    }


@router.get("/me")
def read_current_user(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """Return the currently authenticated user's profile."""
    return {"user": user}
