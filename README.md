# TideProof

**Evidence-driven mangrove restoration verification and audit intelligence platform** by **Team EcoVoxels**.

## Repository Structure

- `backend/` — Python + FastAPI + SQLite API and geospatial/statistical verification modules
- `data_pipeline/` — Offline preprocessing & caching scripts (`GeoPandas`, `Shapely`, `Rasterio`, `NumPy`, `Pandas`) that populate SQLite
- `frontend/` — React + Vite + TypeScript + Tailwind CSS + MapLibre GL JS client
- `docs/` — Shared team documentation:
  - [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md)
  - [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md)
  - [`docs/GIT_WORKFLOW.md`](docs/GIT_WORKFLOW.md)

## Scope Guardrails

TideProof is strictly focused on offline-cached satellite evidence verification and audit prioritization. It intentionally excludes blockchain, chatbots, deep-learning training loops, drone integrations, live satellite API calls during demo runtime, marketplaces, and payment systems.
