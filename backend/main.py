"""TideProof FastAPI application entrypoint."""

import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from backend.database import init_db
from backend.routers.audit import router as audit_router
from backend.routers.auth import router as auth_router
from backend.routers.claims import router as claims_router
from backend.routers.layers import router as layers_router
from backend.routers.ledger import router as ledger_router
from backend.routers.uploads import router as uploads_router
from backend.routers.validation import router as validation_router
from backend.services.evaluator import warm_cache
from backend.services.validation import get_cached_validation_summary


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Initialize DB tables/migrations and precompute evaluated claims, GMW layers, and validation suite."""
    init_db(reset=False)
    warm_cache()
    get_cached_validation_summary()
    yield


app = FastAPI(
    title="TideProof API",
    description="Evidence-driven mangrove restoration verification and audit intelligence platform.",
    version="0.1.0",
    lifespan=lifespan,
)

_cors_raw = os.getenv("TIDEPROOF_CORS_ORIGINS", "").strip()
_cors_origins = [o.strip().rstrip("/") for o in _cors_raw.split(",") if o.strip() and o.strip() != "*"]
if "http://localhost:5173" not in _cors_origins:
    _cors_origins.append("http://localhost:5173")

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_origin_regex=r"^http://(localhost|127\.0\.0\.1):\d+$",
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    """Attach baseline HTTP security headers without breaking API or SPA responses."""
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response

app.include_router(auth_router)
app.include_router(claims_router)
app.include_router(uploads_router)
app.include_router(layers_router)
app.include_router(audit_router)
app.include_router(ledger_router)
app.include_router(validation_router)


@app.get("/health")
def health_check() -> dict[str, str]:
    """Basic liveness endpoint."""
    return {"status": "ok", "service": "tideproof-backend"}
