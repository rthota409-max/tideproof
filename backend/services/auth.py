"""Local offline authentication: PBKDF2-HMAC-SHA256 passwords & HS256 JWT tokens."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from backend.database import get_connection

JWT_SECRET = os.getenv("TIDEPROOF_JWT_SECRET", "tideproof-offline-demo-signing-key-2026")
JWT_EXPIRY_SECONDS = 60 * 60 * 12  # 12 hours
PBKDF2_ITERATIONS = 120_000

_bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    """Hash a password using salted PBKDF2-HMAC-SHA256."""
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        PBKDF2_ITERATIONS,
    )
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a plaintext password against a stored PBKDF2-HMAC-SHA256 hash."""
    try:
        scheme, iter_str, salt, hex_digest = stored_hash.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        iterations = int(iter_str)
        dk = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            salt.encode("utf-8"),
            iterations,
        )
        return hmac.compare_digest(dk.hex(), hex_digest)
    except (ValueError, TypeError):
        return False


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode(segment + padding)


def create_access_token(user: dict[str, Any]) -> str:
    """Issue a standard HS256 JWT token containing user identity and role."""
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": user["username"],
        "user_id": user["id"],
        "username": user["username"],
        "display_name": user["display_name"],
        "organization": user["organization"],
        "role": user["role"],
        "iat": now,
        "exp": now + JWT_EXPIRY_SECONDS,
    }
    h_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    sig = hmac.new(JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{h_b64}.{p_b64}.{_b64url_encode(sig)}"


def decode_access_token(token: str) -> dict[str, Any]:
    """Verify HS256 JWT signature and expiration, returning payload claims."""
    try:
        parts = token.split(".")
        if len(parts) != 3:
            raise ValueError("Malformed JWT")
        h_b64, p_b64, s_b64 = parts
        signing_input = f"{h_b64}.{p_b64}".encode("ascii")
        expected_sig = hmac.new(JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
        actual_sig = _b64url_decode(s_b64)
        if not hmac.compare_digest(expected_sig, actual_sig):
            raise ValueError("Invalid JWT signature")
        payload = json.loads(_b64url_decode(p_b64).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            raise ValueError("Token expired")
        return payload
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc


VALID_ROLES = ("community_user", "verifier_buyer")


def register_user(
    username: str,
    password: str,
    display_name: str,
    organization: str,
    role: str,
    db_path: Path | None = None,
) -> dict[str, Any]:
    """Register a new local user account with salted PBKDF2-HMAC-SHA256 password."""
    clean_username = username.strip()
    if role not in VALID_ROLES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Role must be one of {VALID_ROLES}",
        )
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    pw_hash = hash_password(password)

    with get_connection(db_path) as conn:
        existing = conn.execute(
            "SELECT id FROM users WHERE username = ?",
            (clean_username,),
        ).fetchone()
        if existing is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Username '{clean_username}' is already taken.",
            )
        cur = conn.execute(
            """
            INSERT INTO users (username, display_name, organization, role, password_hash, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (clean_username, display_name.strip(), organization.strip(), role, pw_hash, now_iso),
        )
        conn.commit()
        user_id = int(cur.lastrowid)

    return {
        "id": user_id,
        "username": clean_username,
        "display_name": display_name.strip(),
        "organization": organization.strip(),
        "role": role,
        "created_at": now_iso,
    }


def authenticate_user(
    username: str,
    password: str,
    db_path: Path | None = None,
) -> dict[str, Any] | None:
    """Validate username & password against SQLite users table."""
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE username = ?",
            (username.strip(),),
        ).fetchone()
    if row is None:
        return None
    user = dict(row)
    if not verify_password(password, user["password_hash"]):
        return None
    return {
        "id": user["id"],
        "username": user["username"],
        "display_name": user["display_name"],
        "organization": user["organization"],
        "role": user["role"],
        "created_at": user["created_at"],
    }


def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
) -> dict[str, Any] | None:
    """Return authenticated user if a valid Bearer token is provided, else None."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        return None
    try:
        payload = decode_access_token(credentials.credentials)
        return {
            "id": payload["user_id"],
            "username": payload["username"],
            "display_name": payload["display_name"],
            "organization": payload["organization"],
            "role": payload["role"],
        }
    except HTTPException:
        return None


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
) -> dict[str, Any]:
    """FastAPI dependency returning the authenticated user from Bearer JWT."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    payload = decode_access_token(credentials.credentials)
    return {
        "id": payload["user_id"],
        "username": payload["username"],
        "display_name": payload["display_name"],
        "organization": payload["organization"],
        "role": payload["role"],
    }


def require_roles(allowed_roles: list[str]) -> Callable[[dict[str, Any]], dict[str, Any]]:
    """FastAPI dependency factory enforcing RBAC role membership."""

    def _guard(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        if user["role"] not in allowed_roles:
            allowed_str = ", ".join(allowed_roles)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{user['role']}' is not authorized for this action (requires: {allowed_str}).",
            )
        return user

    return _guard
