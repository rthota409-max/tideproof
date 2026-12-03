"""TideProof FastAPI application entrypoint."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.routers.audit import router as audit_router
from backend.routers.claims import router as claims_router
from backend.routers.layers import router as layers_router

app = FastAPI(
    title="TideProof API",
    description="Evidence-driven mangrove restoration verification and audit intelligence platform.",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_origin_regex=r"^http://(localhost|127\.0\.0\.1):\d+$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(claims_router)
app.include_router(layers_router)
app.include_router(audit_router)


@app.get("/health")
def health_check() -> dict[str, str]:
    """Basic liveness endpoint."""
    return {"status": "ok", "service": "tideproof-backend"}
