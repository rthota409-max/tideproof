"""TideProof FastAPI application entrypoint."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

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
    """Precompute and cache all evaluated claims, GMW layers, and validation suite at startup."""
    warm_cache()
    get_cached_validation_summary()
    yield


app = FastAPI(
    title="TideProof API",
    description="Evidence-driven mangrove restoration verification and audit intelligence platform.",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_origin_regex=r"^http://(localhost|127\.0\.0\.1):\d+$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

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
