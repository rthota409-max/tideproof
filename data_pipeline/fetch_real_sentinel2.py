"""Fetch real Sentinel-2 L2A scenes over Pichavaram via Element84 STAC, compute NDVI/MNDWI with Rasterio, and persist to SQLite."""

from __future__ import annotations

import json
import math
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from pystac_client import Client
from rasterio.enums import Resampling
from rasterio.features import geometry_mask, geometry_window
from rasterio.warp import transform_geom
from shapely import transform as shapely_transform
from shapely.geometry import Polygon, mapping, shape

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.database import DB_PATH, get_connection, init_db  # noqa: E402
from backend.services.ledger import append_ledger_block  # noqa: E402

STAC_URL = "https://earth-search.aws.element84.com/v1"
PICHAVARAM_BBOX = [79.75, 11.39, 79.82, 11.46]
DATE_RANGE = "2019-01-01/2025-12-31"

REF_LAT_RAD = math.radians(11.43)
METERS_PER_DEG_LON = 111_320.0 * math.cos(REF_LAT_RAD)
METERS_PER_DEG_LAT = 110_574.0


def _make_polygon(lon: float, lat: float, rx: float, ry: float) -> Polygon:
    angles = np.linspace(0, 2 * math.pi, 8, endpoint=False)
    coords = [
        (round(lon + rx * math.cos(a), 6), round(lat + ry * math.sin(a), 6))
        for a in angles
    ]
    coords.append(coords[0])
    return Polygon(coords)


def _to_local_meters(geom: Polygon) -> Polygon:
    return shapely_transform(
        geom,
        lambda coords: coords * [METERS_PER_DEG_LON, METERS_PER_DEG_LAT],
    )


def _area_hectares(geom: Polygon) -> float:
    return round(float(_to_local_meters(geom).area) / 10_000.0, 2)


def _build_real_claims() -> list[dict[str, Any]]:
    return [
        {
            "claim_code": "REAL-S2-001",
            "organization_name": "Pichavaram Forest & Coastal Study",
            "community_name": "Pichavaram Core Reserve",
            "site_name": "Pichavaram Core Mangrove Canopy",
            "claimed_planting_date": "2021-01-15",
            "geometry": _make_polygon(79.7895, 11.4215, 0.0016, 0.0014),
            "community_notes": "Real Sentinel-2 L2A test plot centered on mature Pichavaram mangrove island.",
        },
        {
            "claim_code": "REAL-S2-002",
            "organization_name": "Killai Coastal Collective",
            "community_name": "Killai Estuarine Fringe",
            "site_name": "Killai Estuarine Fringe Zone",
            "claimed_planting_date": "2020-07-01",
            "geometry": _make_polygon(79.7755, 11.4395, 0.0014, 0.0012),
            "community_notes": "Real Sentinel-2 L2A test plot along Killai estuarine fringe.",
        },
        {
            "claim_code": "REAL-S2-003",
            "organization_name": "Vellar Micro-Plot Initiative",
            "community_name": "Vellar Inlet Unit",
            "site_name": "Small Tidal Inlet Plot",
            "claimed_planting_date": "2022-02-15",
            "geometry": _make_polygon(79.7965, 11.4165, 0.00028, 0.00028),
            "community_notes": "Real Sentinel-2 L2A small-plot (<0.4 ha) test near southern tidal inlet.",
        },
    ]


def _build_real_controls() -> list[dict[str, Any]]:
    coords = [
        (79.7660, 11.4380), (79.7680, 11.4310), (79.7690, 11.4210),
        (79.7710, 11.4150), (79.7760, 11.4110), (79.7830, 11.4110),
        (79.7910, 11.4110), (79.7990, 11.4120), (79.8020, 11.4220),
        (79.8025, 11.4310), (79.8010, 11.4400), (79.7950, 11.4450),
        (79.7880, 11.4460), (79.7800, 11.4460), (79.7740, 11.4470),
    ]
    return [
        {
            "control_id": f"REAL-CTRL-{i+1:03d}",
            "geometry": _make_polygon(lon, lat, 0.0011, 0.0010),
        }
        for i, (lon, lat) in enumerate(coords)
    ]


def _select_scenes(items: list[Any], max_per_half_year: int = 2) -> list[Any]:
    """Select up to 1-2 clearest scenes per half-year across 2019-2025."""
    buckets: dict[str, list[Any]] = defaultdict(list)
    for item in items:
        dt = str(item.properties.get("datetime", ""))[:10]
        if len(dt) < 7:
            continue
        year = int(dt[:4])
        month = int(dt[5:7])
        half = "H1" if month <= 6 else "H2"
        buckets[f"{year}-{half}"].append(item)

    selected: list[Any] = []
    for key in sorted(buckets.keys()):
        sorted_bucket = sorted(
            buckets[key],
            key=lambda it: float(it.properties.get("eo:cloud_cover", 100.0)),
        )
        selected.extend(sorted_bucket[:max_per_half_year])

    selected.sort(key=lambda it: str(it.properties.get("datetime", "")))
    return selected[:18]


def _band_scale_offset(item: Any, asset_key: str) -> tuple[float, float]:
    """Return (scale, offset_dn) from STAC raster:bands metadata."""
    scale = 0.0001
    offset_dn = 0.0
    asset = item.assets.get(asset_key)
    if asset and asset.extra_fields:
        rb = asset.extra_fields.get("raster:bands")
        if isinstance(rb, list) and rb and isinstance(rb[0], dict):
            if "scale" in rb[0]:
                scale = float(rb[0]["scale"])
            if "offset" in rb[0]:
                raw_off = float(rb[0]["offset"])
                offset_dn = raw_off / scale if abs(raw_off) <= 1.0 else raw_off
                return scale, offset_dn
    dt = str(item.properties.get("datetime", ""))[:10]
    baseline = str(item.properties.get("s2:processing_baseline", ""))
    if baseline >= "04.00" or dt >= "2022-01-25":
        offset_dn = -1000.0
    return scale, offset_dn


def _read_clipped_indices(
    item: Any,
    plots: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Open clipped windows of B03, B04, B08, B11, SCL and compute masked NDVI/MNDWI."""
    needed_assets = ("red", "green", "nir", "swir16", "scl")
    for k in needed_assets:
        if k not in item.assets:
            raise KeyError(f"Scene {item.id} missing asset '{k}'")

    red_href = item.assets["red"].href
    green_href = item.assets["green"].href
    nir_href = item.assets["nir"].href
    swir_href = item.assets["swir16"].href
    scl_href = item.assets["scl"].href

    scale_red, off_red = _band_scale_offset(item, "red")
    scale_green, off_green = _band_scale_offset(item, "green")
    scale_nir, off_nir = _band_scale_offset(item, "nir")
    scale_swir, off_swir = _band_scale_offset(item, "swir16")

    results: list[dict[str, Any]] = []
    env_opts = {
        "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
        "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif,.TIF",
        "GDAL_HTTP_TIMEOUT": "30",
        "GDAL_HTTP_MAX_RETRY": "3",
        "GDAL_HTTP_RETRY_DELAY": "1",
    }

    with rasterio.Env(**env_opts):
        with (
            rasterio.open(red_href) as src_red,
            rasterio.open(green_href) as src_green,
            rasterio.open(nir_href) as src_nir,
            rasterio.open(swir_href) as src_swir,
            rasterio.open(scl_href) as src_scl,
        ):
            crs_10m = src_red.crs
            geoms_utm = [
                transform_geom("EPSG:4326", crs_10m, mapping(p["geometry"]))
                for p in plots
            ]
            # Read ONE union window covering all 18 Pichavaram plots (5 HTTP reads instead of 90)
            win_10m = geometry_window(src_red, geoms_utm, pad_x=2, pad_y=2)
            h10, w10 = int(win_10m.height), int(win_10m.width)
            if h10 <= 0 or w10 <= 0:
                return results

            win_transform = src_red.window_transform(win_10m)
            raw_red = src_red.read(1, window=win_10m).astype(np.float32)
            raw_green = src_green.read(1, window=win_10m).astype(np.float32)
            raw_nir = src_nir.read(1, window=win_10m).astype(np.float32)

            bounds_10m = rasterio.windows.bounds(win_10m, src_red.transform)
            win_20m = rasterio.windows.from_bounds(*bounds_10m, transform=src_swir.transform)
            raw_swir = src_swir.read(
                1,
                window=win_20m,
                out_shape=(h10, w10),
                resampling=Resampling.bilinear,
            ).astype(np.float32)
            scl = src_scl.read(
                1,
                window=win_20m,
                out_shape=(h10, w10),
                resampling=Resampling.nearest,
            )

            scl_valid = np.isin(scl, [4, 5, 6, 7])
            nonzero_mask = (raw_red > 0) & (raw_green > 0) & (raw_nir > 0) & (raw_swir > 0)

            for plot, geom_utm in zip(plots, geoms_utm):
                poly_mask = geometry_mask(
                    [geom_utm],
                    out_shape=(h10, w10),
                    transform=win_transform,
                    invert=True,
                )
                inside_count = int(np.count_nonzero(poly_mask))
                valid_mask = poly_mask & scl_valid & nonzero_mask
                valid_count = int(np.count_nonzero(valid_mask))

                if inside_count == 0 or valid_count == 0:
                    continue

                # Apply PB 04.00+ (-1000 DN) offset only when the scene's valid DNs actually carry the +1000 pedestal
                def _to_refl(arr: np.ndarray, scale: float, off_dn: float) -> np.ndarray:
                    if off_dn < 0 and float(np.percentile(arr[valid_mask], 10)) < abs(off_dn):
                        eff_off = 0.0
                    else:
                        eff_off = off_dn
                    return np.clip((arr + eff_off) * scale, 0.0001, 1.0)

                red = _to_refl(raw_red, scale_red, off_red)
                green = _to_refl(raw_green, scale_green, off_green)
                nir = _to_refl(raw_nir, scale_nir, off_nir)
                swir = _to_refl(raw_swir, scale_swir, off_swir)

                ndvi_vals = (nir[valid_mask] - red[valid_mask]) / (nir[valid_mask] + red[valid_mask])
                mndwi_vals = (green[valid_mask] - swir[valid_mask]) / (green[valid_mask] + swir[valid_mask])

                results.append(
                    {
                        "id": plot.get("claim_code") or plot["control_id"],
                        "is_claim": "claim_code" in plot,
                        "ndvi": round(float(np.clip(np.mean(ndvi_vals), -1.0, 1.0)), 4),
                        "mndwi": round(float(np.clip(np.mean(mndwi_vals), -1.0, 1.0)), 4),
                        "valid_pixel_ratio": round(valid_count / inside_count, 4),
                        "pixel_count": valid_count,
                    }
                )

    return results


def ingest_real_sentinel2(db_path: Path = DB_PATH) -> None:
    """Query Element84 STAC, compute real NDVI/MNDWI via Rasterio, and persist to SQLite."""
    init_db(db_path=db_path, reset=False)

    print(f"[STAC] Querying {STAC_URL} (sentinel-2-l2a, bbox={PICHAVARAM_BBOX}, {DATE_RANGE})...")
    try:
        catalog = Client.open(STAC_URL)
        search = catalog.search(
            collections=["sentinel-2-l2a"],
            bbox=PICHAVARAM_BBOX,
            datetime=DATE_RANGE,
            query={"eo:cloud_cover": {"lt": 30}},
            limit=100,
            max_items=120,
        )
        items = list(search.items())
    except Exception as exc:
        print(f"[ERROR] Element84 STAC query failed ({exc}). Exiting cleanly without fabricating data.")
        sys.exit(1)

    scenes = _select_scenes(items, max_per_half_year=2)
    if not scenes:
        print("[ERROR] No cloud-free Sentinel-2 L2A scenes returned. Exiting cleanly.")
        sys.exit(1)

    print(f"[STAC] Selected {len(scenes)} clearest scenes across 2019-2025.")
    real_claims = _build_real_claims()
    real_controls = _build_real_controls()
    all_plots = [*real_claims, *real_controls]

    obs_by_plot: dict[str, list[dict[str, Any]]] = defaultdict(list)
    used_scenes: list[dict[str, Any]] = []

    for item in scenes:
        acq_date = str(item.properties.get("datetime", ""))[:10]
        ym = acq_date[:7]
        cloud = round(float(item.properties.get("eo:cloud_cover", 0.0)), 2)
        try:
            plot_obs = _read_clipped_indices(item, all_plots)
        except Exception as exc:
            print(f"  [SKIP] {item.id} ({acq_date}): {exc}")
            continue

        if not plot_obs:
            continue

        used_scenes.append(
            {
                "scene_id": item.id,
                "acquisition_date": acq_date,
                "cloud_cover_pct": cloud,
            }
        )
        claim_obs = [o for o in plot_obs if o["is_claim"]]
        for o in plot_obs:
            obs_by_plot[o["id"]].append(
                {
                    "date": ym,
                    "ndvi": o["ndvi"],
                    "mndwi": o["mndwi"],
                    "valid_pixel_ratio": o["valid_pixel_ratio"],
                }
            )
        summary_str = " | ".join(
            f"{o['id']}: px={o['pixel_count']} NDVI={o['ndvi']:.3f} MNDWI={o['mndwi']:.3f}"
            for o in claim_obs
        )
        print(f"  [OK] {item.id} ({acq_date}, cloud={cloud}%) -> {summary_str}")

    if not used_scenes:
        print("[ERROR] Failed to read pixels from any STAC scene. Exiting cleanly.")
        sys.exit(1)

    avg_cloud = round(float(np.mean([s["cloud_cover_pct"] for s in used_scenes])), 2)
    scenes_json = json.dumps(used_scenes)

    with get_connection(db_path) as conn:
        # Remove prior real_sentinel2 rows for clean idempotency (keep all 24 synthetic claims intact)
        prior_real_ids = [
            r["id"]
            for r in conn.execute("SELECT id FROM claims WHERE data_origin = 'real_sentinel2'").fetchall()
        ]
        if prior_real_ids:
            placeholders = ",".join("?" for _ in prior_real_ids)
            conn.execute(f"DELETE FROM time_series WHERE claim_id IN ({placeholders})", prior_real_ids)
            conn.execute(f"DELETE FROM source_records WHERE claim_id IN ({placeholders})", prior_real_ids)
            conn.execute(f"DELETE FROM claims WHERE id IN ({placeholders})", prior_real_ids)

        gmw_polys = [
            shape(json.loads(r["geometry_geojson"]))
            for r in conn.execute("SELECT geometry_geojson FROM gmw_baseline").fetchall()
        ]

        def _dedup_by_month(pts: list[dict[str, Any]]) -> list[dict[str, Any]]:
            by_ym: dict[str, list[dict[str, Any]]] = defaultdict(list)
            for p in pts:
                by_ym[p["date"]].append(p)
            merged: list[dict[str, Any]] = []
            for ym_key in sorted(by_ym.keys()):
                grp = by_ym[ym_key]
                merged.append(
                    {
                        "date": ym_key,
                        "ndvi": round(float(np.mean([g["ndvi"] for g in grp])), 4),
                        "mndwi": round(float(np.mean([g["mndwi"] for g in grp])), 4),
                        "valid_pixel_ratio": round(float(np.mean([g["valid_pixel_ratio"] for g in grp])), 4),
                    }
                )
            return merged

        for cl in real_claims:
            poly = cl["geometry"]
            area_ha = _area_hectares(poly)
            claim_m = _to_local_meters(poly)
            overlap_area = sum(claim_m.intersection(_to_local_meters(g)).area for g in gmw_polys)
            gmw_pct = round(min(max((overlap_area / claim_m.area) * 100.0, 0.0), 100.0), 2)
            c_obs = _dedup_by_month(obs_by_plot.get(cl["claim_code"], []))

            cur = conn.execute(
                """
                INSERT INTO claims (
                    claim_code, organization_name, community_name, site_name, region,
                    claimed_planting_date, area_hectares, geometry_geojson,
                    gmw_pre_restoration_cover_pct, cloud_cover_pct, observation_count,
                    community_notes, owner_username, data_origin, scene_ids_json
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'real_sentinel2', ?)
                """,
                (
                    cl["claim_code"],
                    cl["organization_name"],
                    cl["community_name"],
                    cl["site_name"],
                    "Pichavaram Estuary",
                    cl["claimed_planting_date"],
                    area_ha,
                    json.dumps(mapping(poly)),
                    gmw_pct,
                    avg_cloud,
                    len(c_obs),
                    cl["community_notes"],
                    scenes_json,
                ),
            )
            new_cid = int(cur.lastrowid)

            # Insert real claim observations + 15 real control observations
            ts_rows: list[tuple[Any, ...]] = []
            for pt in c_obs:
                ts_rows.append(
                    (new_cid, pt["date"], "claim", None, pt["ndvi"], pt["mndwi"], pt["valid_pixel_ratio"], "real_sentinel2")
                )
            for ctrl in real_controls:
                ctrl_id = ctrl["control_id"]
                for pt in _dedup_by_month(obs_by_plot.get(ctrl_id, [])):
                    ts_rows.append(
                        (new_cid, pt["date"], "control_pool", ctrl_id, pt["ndvi"], pt["mndwi"], pt["valid_pixel_ratio"], "real_sentinel2")
                    )

            conn.executemany(
                """
                INSERT INTO time_series (
                    claim_id, date, plot_type, control_id, ndvi, mndwi, valid_pixel_ratio, data_origin
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                ts_rows,
            )

            base_saplings = max(300, int(round(area_ha * 1600)))
            conn.executemany(
                """
                INSERT INTO source_records (
                    claim_id, source_name, area_hectares, sapling_count, claimed_planting_date, notes
                )
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                [
                    (new_cid, "Village Notebook", area_ha, base_saplings, cl["claimed_planting_date"], "Real Sentinel-2 validation plot."),
                    (new_cid, "Forest Dept File", area_ha, base_saplings, cl["claimed_planting_date"], "Compartment reference polygon."),
                    (new_cid, "Consultant Spreadsheet", area_ha, base_saplings, cl["claimed_planting_date"], "STAC/Rasterio verification plot."),
                ],
            )
        conn.commit()

    append_ledger_block(
        claim_id="REAL-S2-BATCH",
        editor_role="Rasterio STAC Pipeline",
        action="REAL_SATELLITE_INGESTED",
        payload={
            "scene_count": len(used_scenes),
            "first_scene_id": used_scenes[0]["scene_id"],
            "last_scene_id": used_scenes[-1]["scene_id"],
            "claims_ingested": [c["claim_code"] for c in real_claims],
            "controls_ingested": len(real_controls),
        },
        db_path=db_path,
    )
    print(
        f"[DONE] Persisted {len(real_claims)} real Sentinel-2 claims + {len(real_controls)} real controls "
        f"({len(used_scenes)} scenes: {used_scenes[0]['scene_id']} .. {used_scenes[-1]['scene_id']})."
    )


if __name__ == "__main__":
    ingest_real_sentinel2()
