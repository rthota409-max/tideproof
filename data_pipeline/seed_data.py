"""Offline seed script to populate TideProof SQLite DB with Pichavaram demo data.

Generates:
- Historical Global Mangrove Watch (GMW) 2020 baseline polygons
- 24 restoration claims covering CONSISTENT, CONTRADICTED, NOT YET VERIFIABLE, and DISPUTED
- 150 environmentally comparable coastal control patches with quarterly 2018-2025 NDVI/MNDWI
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np
from shapely.geometry import Polygon, mapping
from shapely.ops import transform

# Ensure project root is importable when running as `python data_pipeline/seed_data.py`
ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.database import DB_PATH, get_connection, init_db  # noqa: E402

REGION_NAME = "Pichavaram Estuary"
REF_LAT_RAD = math.radians(11.43)
METERS_PER_DEG_LON = 111_320.0 * math.cos(REF_LAT_RAD)
METERS_PER_DEG_LAT = 110_574.0

# Quarterly dates from 2018-01 to 2025-10 (32 observations per plot)
QUARTERLY_DATES = [
    f"{year}-{month:02d}"
    for year in range(2018, 2026)
    for month in (1, 4, 7, 10)
]


def _make_rect_polygon(center_lon: float, center_lat: float, width_deg: float, height_deg: float) -> Polygon:
    """Create a closed rectangular Shapely Polygon around (center_lon, center_lat)."""
    hw = width_deg / 2.0
    hh = height_deg / 2.0
    return Polygon(
        [
            (round(center_lon - hw, 6), round(center_lat - hh, 6)),
            (round(center_lon + hw, 6), round(center_lat - hh, 6)),
            (round(center_lon + hw, 6), round(center_lat + hh, 6)),
            (round(center_lon - hw, 6), round(center_lat + hh, 6)),
            (round(center_lon - hw, 6), round(center_lat - hh, 6)),
        ]
    )


def _to_local_meters(geom: Polygon) -> Polygon:
    """Project WGS84 polygon to local tangent-plane meters for area/overlap calculation."""
    return transform(lambda x, y: (x * METERS_PER_DEG_LON, y * METERS_PER_DEG_LAT), geom)


def _area_hectares(geom: Polygon) -> float:
    """Compute polygon area in hectares using local tangent-plane meter projection."""
    return round(float(_to_local_meters(geom).area) / 10_000.0, 2)


def _gmw_overlap_pct(claim_poly: Polygon, gmw_polys: list[Polygon]) -> float:
    """Calculate percentage of claim polygon intersecting cached GMW baseline polygons."""
    claim_m = _to_local_meters(claim_poly)
    if claim_m.area <= 0:
        return 0.0
    overlap_area = sum(claim_m.intersection(_to_local_meters(g)).area for g in gmw_polys)
    return round(min(max((overlap_area / claim_m.area) * 100.0, 0.0), 100.0), 2)


def _build_gmw_baseline() -> list[dict[str, Any]]:
    """Create 8 historical GMW 2020 intact mangrove polygons in the Pichavaram corridor."""
    specs = [
        ("GMW-2020-001", 79.7760, 11.4340, 0.0055, 0.0045),
        ("GMW-2020-002", 79.7840, 11.4380, 0.0060, 0.0040),
        ("GMW-2020-003", 79.7920, 11.4320, 0.0050, 0.0050),
        ("GMW-2020-004", 79.7800, 11.4250, 0.0065, 0.0038),
        ("GMW-2020-005", 79.7890, 11.4210, 0.0048, 0.0042),
        ("GMW-2020-006", 79.7980, 11.4280, 0.0052, 0.0046),
        ("GMW-2020-007", 79.7730, 11.4180, 0.0045, 0.0038),
        ("GMW-2020-008", 79.8040, 11.4190, 0.0058, 0.0040),
    ]
    rows = []
    for gmw_id, lon, lat, w, h in specs:
        poly = _make_rect_polygon(lon, lat, w, h)
        rows.append(
            {
                "gmw_id": gmw_id,
                "baseline_year": 2020,
                "area_ha": _area_hectares(poly),
                "geometry": poly,
                "geometry_geojson": json.dumps(mapping(poly)),
            }
        )
    return rows


def _build_claim_specs() -> list[dict[str, Any]]:
    """Define 24 restoration claim specifications covering all 4 audit verdicts."""
    return [
        # --- 8 CONSISTENT claims (low GMW overlap, strong post-planting NDVI gain) ---
        {
            "claim_code": "CLM-2024-001",
            "organization_name": "Coastal Restoration Trust",
            "community_name": "Killai Fisherfolk Collective",
            "site_name": "Killai North Mudflat A",
            "claimed_planting_date": "2020-07-15",
            "lon": 79.7660, "lat": 11.4440, "w": 0.0042, "h": 0.0036,
            "cloud_cover_pct": 12.4, "observation_count": 31,
            "scenario": "consistent",
            "community_notes": "Community-led Rhizophora apiculata canal-bank planting on barren tidal flat.",
        },
        {
            "claim_code": "CLM-2024-002",
            "organization_name": "Coastal Restoration Trust",
            "community_name": "Pichavaram Gram Sabha",
            "site_name": "Vellar Channel Fringe B",
            "claimed_planting_date": "2020-01-20",
            "lon": 79.7740, "lat": 11.4460, "w": 0.0038, "h": 0.0032,
            "cloud_cover_pct": 14.8, "observation_count": 30,
            "scenario": "consistent",
            "community_notes": "Fish-bone tidal channel restoration with Avicennia marina.",
        },
        {
            "claim_code": "CLM-2024-003",
            "organization_name": "Coromandel Blue Carbon",
            "community_name": "MGR Nagar Women Self-Help Group",
            "site_name": "MGR Nagar Lagoon East",
            "claimed_planting_date": "2021-04-10",
            "lon": 79.7820, "lat": 11.4470, "w": 0.0045, "h": 0.0035,
            "cloud_cover_pct": 11.2, "observation_count": 31,
            "scenario": "consistent",
            "community_notes": "Nursery-raised seedlings transplanted after monsoon salinity drop.",
        },
        {
            "claim_code": "CLM-2024-004",
            "organization_name": "Coromandel Blue Carbon",
            "community_name": "Chidambaram Estuary Council",
            "site_name": "Chidambaram South Shoal",
            "claimed_planting_date": "2019-10-05",
            "lon": 79.7900, "lat": 11.4450, "w": 0.0040, "h": 0.0034,
            "cloud_cover_pct": 16.5, "observation_count": 32,
            "scenario": "consistent",
            "community_notes": "Hydrological reconnection and mixed mangrove species establishment.",
        },
        {
            "claim_code": "CLM-2024-005",
            "organization_name": "Delta Green Initiative",
            "community_name": "T.S. Pettai Youth Guild",
            "site_name": "Pettai Creek Restoration",
            "claimed_planting_date": "2021-07-01",
            "lon": 79.7980, "lat": 11.4440, "w": 0.0036, "h": 0.0030,
            "cloud_cover_pct": 18.0, "observation_count": 29,
            "scenario": "consistent",
            "community_notes": "Buffer zone rehabilitation adjacent to aquaculture bunds.",
        },
        {
            "claim_code": "CLM-2024-006",
            "organization_name": "Delta Green Initiative",
            "community_name": "Kille Backwater Society",
            "site_name": "Kille Spit Plot 2",
            "claimed_planting_date": "2020-10-18",
            "lon": 79.8060, "lat": 11.4420, "w": 0.0034, "h": 0.0028,
            "cloud_cover_pct": 15.1, "observation_count": 30,
            "scenario": "consistent",
            "community_notes": "Dense propagule planting along sheltered inner mudbank.",
        },
        {
            "claim_code": "CLM-2024-007",
            "organization_name": "Tamil Coastal Stewardship",
            "community_name": "Pazhayar Boatmen Union",
            "site_name": "Pazhayar Tidal Flat West",
            "claimed_planting_date": "2022-01-12",
            "lon": 79.7660, "lat": 11.4080, "w": 0.0040, "h": 0.0032,
            "cloud_cover_pct": 13.7, "observation_count": 30,
            "scenario": "consistent",
            "community_notes": "Post-cyclone degraded flat replanted with native Bruguiera.",
        },
        {
            "claim_code": "CLM-2024-008",
            "organization_name": "Tamil Coastal Stewardship",
            "community_name": "Coleroon Delta Cooperative",
            "site_name": "Coleroon North Bank",
            "claimed_planting_date": "2021-01-25",
            "lon": 79.7750, "lat": 11.4060, "w": 0.0044, "h": 0.0030,
            "cloud_cover_pct": 19.3, "observation_count": 29,
            "scenario": "consistent",
            "community_notes": "Silt-trap assisted mangrove colonization along northern channel.",
        },

        # --- 6 CONTRADICTED claims (3 pre-existing GMW canopy, 3 flat/declining mudflat) ---
        {
            "claim_code": "CLM-2024-009",
            "organization_name": "Verdant Carbon Ventures",
            "community_name": "Killai North Hamlet",
            "site_name": "Pichavaram Core Block 1",
            "claimed_planting_date": "2021-04-01",
            "lon": 79.7760, "lat": 11.4340, "w": 0.0046, "h": 0.0038,  # Overlaps GMW-2020-001
            "cloud_cover_pct": 14.0, "observation_count": 31,
            "scenario": "contradicted_preexisting",
            "community_notes": "Claimed as new plantation; boundaries overlap mature reserve canopy.",
        },
        {
            "claim_code": "CLM-2024-010",
            "organization_name": "Verdant Carbon Ventures",
            "community_name": "Pichavaram East Ward",
            "site_name": "Central Island Canopy",
            "claimed_planting_date": "2022-01-10",
            "lon": 79.7840, "lat": 11.4380, "w": 0.0050, "h": 0.0034,  # Overlaps GMW-2020-002
            "cloud_cover_pct": 11.8, "observation_count": 32,
            "scenario": "contradicted_preexisting",
            "community_notes": "Submitted under enrichment planting; historical imagery shows intact forest.",
        },
        {
            "claim_code": "CLM-2024-011",
            "organization_name": "Estuary Offset Partners",
            "community_name": "Samiyarpettai Fisher Group",
            "site_name": "Eastern Reserve Fringe",
            "claimed_planting_date": "2020-10-05",
            "lon": 79.7920, "lat": 11.4320, "w": 0.0044, "h": 0.0042,  # Overlaps GMW-2020-003
            "cloud_cover_pct": 15.6, "observation_count": 30,
            "scenario": "contradicted_preexisting",
            "community_notes": "Reported 40+ ha planted; GMW 2020 baseline already covers >80% of plot.",
        },
        {
            "claim_code": "CLM-2024-012",
            "organization_name": "Estuary Offset Partners",
            "community_name": "Mudasalodai Settlers",
            "site_name": "Outer Sandbar Plot A",
            "claimed_planting_date": "2020-04-12",
            "lon": 79.8120, "lat": 11.4340, "w": 0.0040, "h": 0.0032,
            "cloud_cover_pct": 16.2, "observation_count": 30,
            "scenario": "contradicted_flat",
            "community_notes": "High wave-energy sandbar; seedlings reportedly washed out after monsoon.",
        },
        {
            "claim_code": "CLM-2024-013",
            "organization_name": "Verdant Carbon Ventures",
            "community_name": "Kudikadu Coastal Ward",
            "site_name": "Hyper-Saline Pan West",
            "claimed_planting_date": "2021-01-18",
            "lon": 79.8120, "lat": 11.4250, "w": 0.0038, "h": 0.0030,
            "cloud_cover_pct": 17.4, "observation_count": 29,
            "scenario": "contradicted_flat",
            "community_notes": "No measurable canopy emergence; plot remains bare hypersaline mudflat.",
        },
        {
            "claim_code": "CLM-2024-014",
            "organization_name": "Coastal Restoration Trust",
            "community_name": "Parangipettai Unit",
            "site_name": "Southern Breach Zone",
            "claimed_planting_date": "2020-07-22",
            "lon": 79.7840, "lat": 11.4060, "w": 0.0042, "h": 0.0030,
            "cloud_cover_pct": 14.5, "observation_count": 31,
            "scenario": "contradicted_flat",
            "community_notes": "Tidal inundation persisted; NDVI trajectory tracks unplanted mudflats.",
        },

        # --- 6 NOT YET VERIFIABLE claims (2 recent <14mo, 2 small <0.4ha, 2 cloudy >55%) ---
        {
            "claim_code": "CLM-2024-015",
            "organization_name": "Delta Green Initiative",
            "community_name": "Killai Youth Brigade",
            "site_name": "Recent Nursery Outplant 1",
            "claimed_planting_date": "2024-11-15",
            "lon": 79.7930, "lat": 11.4070, "w": 0.0036, "h": 0.0028,
            "cloud_cover_pct": 18.2, "observation_count": 28,
            "scenario": "unverifiable_recent",
            "community_notes": "Planted Nov 2024; canopy still below Sentinel-2 detection threshold.",
        },
        {
            "claim_code": "CLM-2024-016",
            "organization_name": "Tamil Coastal Stewardship",
            "community_name": "Pichavaram Women Guild",
            "site_name": "Recent Creek Bank 2",
            "claimed_planting_date": "2025-02-10",
            "lon": 79.8020, "lat": 11.4070, "w": 0.0034, "h": 0.0028,
            "cloud_cover_pct": 21.0, "observation_count": 27,
            "scenario": "unverifiable_recent",
            "community_notes": "Planted Feb 2025; insufficient post-planting observation window.",
        },
        {
            "claim_code": "CLM-2024-017",
            "organization_name": "Coromandel Blue Carbon",
            "community_name": "Samiyarpettai Micro-Plot",
            "site_name": "Pocket Strip Alpha",
            "claimed_planting_date": "2021-07-10",
            "lon": 79.8100, "lat": 11.4070, "w": 0.00045, "h": 0.00045,  # ~0.24 ha (< 0.4 ha)
            "cloud_cover_pct": 15.0, "observation_count": 29,
            "scenario": "unverifiable_small",
            "community_notes": "Narrow 0.24 ha canal strip; high mixed-pixel contamination at 10m.",
        },
        {
            "claim_code": "CLM-2024-018",
            "organization_name": "Coastal Restoration Trust",
            "community_name": "Vellar Micro-Nursery",
            "site_name": "Pocket Strip Beta",
            "claimed_planting_date": "2022-04-05",
            "lon": 79.8140, "lat": 11.4070, "w": 0.00050, "h": 0.00050,  # ~0.30 ha (< 0.4 ha)
            "cloud_cover_pct": 17.5, "observation_count": 28,
            "scenario": "unverifiable_small",
            "community_notes": "Small 0.30 ha bund demonstration plot; sub-pixel edge effects dominate.",
        },
        {
            "claim_code": "CLM-2024-019",
            "organization_name": "Estuary Offset Partners",
            "community_name": "Monsoon Belt Collective",
            "site_name": "Cloud-Obscured Inlet A",
            "claimed_planting_date": "2021-10-12",
            "lon": 79.8120, "lat": 11.4430, "w": 0.0038, "h": 0.0030,
            "cloud_cover_pct": 64.5, "observation_count": 11,
            "scenario": "unverifiable_cloudy",
            "community_notes": "Persistent coastal cloud and haze; <35% valid clear-sky acquisitions.",
        },
        {
            "claim_code": "CLM-2024-020",
            "organization_name": "Verdant Carbon Ventures",
            "community_name": "Outer Spit Collective",
            "site_name": "Cloud-Obscured Inlet B",
            "claimed_planting_date": "2022-07-08",
            "lon": 79.8130, "lat": 11.4150, "w": 0.0036, "h": 0.0030,
            "cloud_cover_pct": 71.8, "observation_count": 9,
            "scenario": "unverifiable_cloudy",
            "community_notes": "Severe seasonal cloud cover prevents reliable post-planting trend fit.",
        },

        # --- 4 DISPUTED claims (2 genuinely intersecting pairs from different organizations) ---
        {
            "claim_code": "CLM-2024-021",
            "organization_name": "Coromandel Blue Carbon",
            "community_name": "Killai South Panchayat",
            "site_name": "Shared Creek Parcel West",
            "claimed_planting_date": "2021-04-15",
            "lon": 79.7660, "lat": 11.4250, "w": 0.0044, "h": 0.0034,
            "cloud_cover_pct": 14.2, "observation_count": 30,
            "scenario": "disputed",
            "community_notes": "Boundary overlaps eastern parcel claimed by Vellar Estuary Cooperative.",
        },
        {
            "claim_code": "CLM-2024-022",
            "organization_name": "Vellar Estuary Cooperative",
            "community_name": "Vellar South Ward",
            "site_name": "Shared Creek Parcel East",
            "claimed_planting_date": "2021-06-20",
            "lon": 79.7685, "lat": 11.4250, "w": 0.0044, "h": 0.0034,  # Intersects CLM-2024-021
            "cloud_cover_pct": 15.8, "observation_count": 29,
            "scenario": "disputed",
            "community_notes": "Conflicting registry submission overlapping Coromandel Blue Carbon plot.",
        },
        {
            "claim_code": "CLM-2024-023",
            "organization_name": "Delta Green Initiative",
            "community_name": "Chidambaram Tidal Group",
            "site_name": "Disputed Lagoon North",
            "claimed_planting_date": "2020-10-10",
            "lon": 79.7660, "lat": 11.4340, "w": 0.0040, "h": 0.0034,
            "cloud_cover_pct": 16.0, "observation_count": 31,
            "scenario": "disputed",
            "community_notes": "Double-counted polygon boundary with Tamil Coastal Stewardship.",
        },
        {
            "claim_code": "CLM-2024-024",
            "organization_name": "Tamil Coastal Stewardship",
            "community_name": "Pazhayar Tidal Group",
            "site_name": "Disputed Lagoon South",
            "claimed_planting_date": "2021-01-05",
            "lon": 79.7660, "lat": 11.4320, "w": 0.0040, "h": 0.0034,  # Intersects CLM-2024-023
            "cloud_cover_pct": 14.9, "observation_count": 30,
            "scenario": "disputed",
            "community_notes": "Overlapping spatial boundary requires field boundary adjudication.",
        },
    ]


def _quarter_index(date_str: str) -> float:
    """Convert YYYY-MM string to fractional year."""
    year, month = map(int, date_str.split("-"))
    return year + (month - 1) / 12.0


def _planting_year_frac(iso_date: str) -> float:
    """Convert YYYY-MM-DD string to fractional year."""
    year, month, day = map(int, iso_date.split("-"))
    return year + (month - 1) / 12.0 + (day - 1) / 365.0


def _generate_series_point(
    t: float,
    t_plant: float,
    scenario: str,
    is_control: bool,
    rng: np.random.Generator,
    cloud_cover_pct: float,
) -> tuple[float, float, float]:
    """Generate realistic (ndvi, mndwi, valid_pixel_ratio) for a quarter."""
    seasonal = 0.025 * math.sin(2 * math.pi * (t - 0.1))
    noise = float(rng.normal(0.0, 0.015))
    water_noise = float(rng.normal(0.0, 0.018))

    if is_control:
        # Unplanted tidal mudflat/degraded control twin
        ndvi = 0.14 + seasonal + 0.004 * (t - 2018.0) + noise
        mndwi = 0.28 - seasonal * 0.8 + water_noise
    elif scenario == "consistent":
        elapsed = max(0.0, t - t_plant)
        # Logistic greening curve reaching +0.25 to +0.34 above baseline
        gain = 0.30 / (1.0 + math.exp(-1.5 * (elapsed - 1.6))) if elapsed > 0 else 0.0
        ndvi = 0.14 + gain + seasonal + noise
        mndwi = 0.29 - (gain * 1.25) - seasonal * 0.7 + water_noise
    elif scenario == "contradicted_preexisting":
        # Already mature mangrove canopy since 2018
        ndvi = 0.58 + seasonal + noise
        mndwi = -0.18 - seasonal * 0.5 + water_noise
    elif scenario in ("contradicted_flat", "unverifiable_recent"):
        # Flat or slight washout relative to mudflats
        ndvi = 0.13 + seasonal + noise
        mndwi = 0.30 - seasonal * 0.6 + water_noise
    elif scenario == "unverifiable_small":
        # Mixed water/vegetation edge noise
        ndvi = 0.19 + seasonal + float(rng.normal(0.0, 0.035))
        mndwi = 0.22 - seasonal * 0.6 + float(rng.normal(0.0, 0.04))
    elif scenario == "unverifiable_cloudy":
        # Sparse, noisy observations
        ndvi = 0.20 + seasonal + float(rng.normal(0.0, 0.045))
        mndwi = 0.20 + float(rng.normal(0.0, 0.045))
    else:  # disputed: moderate greening but boundary overlap
        elapsed = max(0.0, t - t_plant)
        gain = 0.22 / (1.0 + math.exp(-1.3 * (elapsed - 1.8))) if elapsed > 0 else 0.0
        ndvi = 0.15 + gain + seasonal + noise
        mndwi = 0.27 - (gain * 1.05) + water_noise

    base_valid = 1.0 - (cloud_cover_pct / 100.0)
    valid_ratio = float(np.clip(base_valid + rng.normal(0.0, 0.05), 0.15, 0.99))

    return (
        round(float(np.clip(ndvi, -0.5, 0.92)), 4),
        round(float(np.clip(mndwi, -0.6, 0.85)), 4),
        round(valid_ratio, 4),
    )


def seed_database(db_path: Path = DB_PATH) -> dict[str, Any]:
    """Reset and populate TideProof SQLite database with cached Pichavaram demo data."""
    rng = np.random.default_rng(42)
    init_db(db_path=db_path, reset=True)

    gmw_rows = _build_gmw_baseline()
    gmw_polys = [r["geometry"] for r in gmw_rows]

    claim_specs = _build_claim_specs()
    claims_to_insert: list[tuple[Any, ...]] = []
    claim_geoms: list[tuple[str, str, Polygon]] = []

    for spec in claim_specs:
        poly = _make_rect_polygon(spec["lon"], spec["lat"], spec["w"], spec["h"])
        area_ha = _area_hectares(poly)
        gmw_pct = _gmw_overlap_pct(poly, gmw_polys)
        claim_geoms.append((spec["claim_code"], spec["organization_name"], poly))
        claims_to_insert.append(
            (
                spec["claim_code"],
                spec["organization_name"],
                spec["community_name"],
                spec["site_name"],
                REGION_NAME,
                spec["claimed_planting_date"],
                area_ha,
                json.dumps(mapping(poly)),
                gmw_pct,
                spec["cloud_cover_pct"],
                spec["observation_count"],
                spec["community_notes"],
            )
        )

    with get_connection(db_path) as conn:
        conn.executemany(
            """
            INSERT INTO gmw_baseline (gmw_id, baseline_year, area_ha, geometry_geojson)
            VALUES (?, ?, ?, ?)
            """,
            [(r["gmw_id"], r["baseline_year"], r["area_ha"], r["geometry_geojson"]) for r in gmw_rows],
        )

        conn.executemany(
            """
            INSERT INTO claims (
                claim_code, organization_name, community_name, site_name, region,
                claimed_planting_date, area_hectares, geometry_geojson,
                gmw_pre_restoration_cover_pct, cloud_cover_pct, observation_count, community_notes
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            claims_to_insert,
        )

        claim_id_rows = conn.execute("SELECT id, claim_code FROM claims ORDER BY id").fetchall()
        code_to_id = {row["claim_code"]: row["id"] for row in claim_id_rows}

        # Assign 150 unique coastal control patches across the 24 claims (18*6 + 6*7 = 150)
        ts_rows: list[tuple[Any, ...]] = []
        control_counter = 1

        for idx, spec in enumerate(claim_specs):
            cid = code_to_id[spec["claim_code"]]
            t_plant = _planting_year_frac(spec["claimed_planting_date"])
            num_controls = 7 if idx >= 18 else 6
            control_ids = [f"CTRL-{control_counter + k:03d}" for k in range(num_controls)]
            control_counter += num_controls

            for date_str in QUARTERLY_DATES:
                t = _quarter_index(date_str)
                c_ndvi, c_mndwi, c_valid = _generate_series_point(
                    t, t_plant, spec["scenario"], is_control=False, rng=rng, cloud_cover_pct=spec["cloud_cover_pct"]
                )
                ts_rows.append((cid, date_str, "claim", None, c_ndvi, c_mndwi, c_valid))

                for ctrl_id in control_ids:
                    p_ndvi, p_mndwi, p_valid = _generate_series_point(
                        t, t_plant, spec["scenario"], is_control=True, rng=rng, cloud_cover_pct=15.0
                    )
                    ts_rows.append((cid, date_str, "control_pool", ctrl_id, p_ndvi, p_mndwi, p_valid))

        conn.executemany(
            """
            INSERT INTO time_series (claim_id, date, plot_type, control_id, ndvi, mndwi, valid_pixel_ratio)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            ts_rows,
        )
        conn.commit()

        # Verification queries
        claim_count = conn.execute("SELECT COUNT(*) FROM claims").fetchone()[0]
        control_count = conn.execute(
            "SELECT COUNT(DISTINCT control_id) FROM time_series WHERE plot_type = 'control_pool'"
        ).fetchone()[0]
        ts_count = conn.execute("SELECT COUNT(*) FROM time_series").fetchone()[0]
        gmw_count = conn.execute("SELECT COUNT(*) FROM gmw_baseline").fetchone()[0]

    # Detect geometric overlaps across claims using Shapely
    overlaps: list[tuple[str, str, str, str]] = []
    for i in range(len(claim_geoms)):
        code_a, org_a, poly_a = claim_geoms[i]
        for j in range(i + 1, len(claim_geoms)):
            code_b, org_b, poly_b = claim_geoms[j]
            if poly_a.intersects(poly_b) and poly_a.intersection(poly_b).area > 0:
                overlaps.append((code_a, org_a, code_b, org_b))

    return {
        "db_path": str(db_path),
        "claims": claim_count,
        "controls": control_count,
        "time_series_rows": ts_count,
        "gmw_polygons": gmw_count,
        "overlaps": overlaps,
    }


if __name__ == "__main__":
    summary = seed_database()
    print("=== TideProof Seed Verification Summary ===")
    print(f"Database:         {summary['db_path']}")
    print(f"Claims seeded:    {summary['claims']}")
    print(f"Control patches:  {summary['controls']}")
    print(f"Time-series rows: {summary['time_series_rows']}")
    print(f"GMW polygons:     {summary['gmw_polygons']}")
    print(f"Geometric overlaps detected ({len(summary['overlaps'])}):")
    for code_a, org_a, code_b, org_b in summary["overlaps"]:
        print(f"  - {code_a} ({org_a}) <-> {code_b} ({org_b})")
