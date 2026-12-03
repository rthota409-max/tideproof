"""Geospatial layer endpoints (cached Global Mangrove Watch baseline)."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, HTTPException, Query
from shapely.geometry import box, shape

from backend.database import get_connection

router = APIRouter(prefix="/api/layers", tags=["layers"])


@router.get("/gmw")
def get_gmw_baseline(bbox: str | None = Query(default=None)) -> dict[str, Any]:
    """Return cached historical Global Mangrove Watch baseline as GeoJSON FeatureCollection."""
    bbox_poly = None
    if bbox:
        try:
            min_lon, min_lat, max_lon, max_lat = map(float, bbox.split(","))
            bbox_poly = box(min_lon, min_lat, max_lon, max_lat)
        except ValueError as exc:
            raise HTTPException(
                status_code=422,
                detail="bbox must be formatted as 'minLon,minLat,maxLon,maxLat'",
            ) from exc

    with get_connection() as conn:
        rows = conn.execute("SELECT gmw_id, baseline_year, area_ha, geometry_geojson FROM gmw_baseline ORDER BY id").fetchall()

    features: list[dict[str, Any]] = []
    for row in rows:
        geom_dict = json.loads(row["geometry_geojson"])
        if bbox_poly is not None and not shape(geom_dict).intersects(bbox_poly):
            continue
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "gmw_id": row["gmw_id"],
                    "baseline_year": row["baseline_year"],
                    "area_ha": row["area_ha"],
                },
                "geometry": geom_dict,
            }
        )

    return {
        "type": "FeatureCollection",
        "metadata": {
            "source": "Global Mangrove Watch (Cached Baseline)",
            "baseline_year": 2020,
            "crs": "EPSG:4326",
        },
        "features": features,
    }
