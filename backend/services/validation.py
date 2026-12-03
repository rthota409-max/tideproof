"""Synthetic stress-test suite and confusion-matrix validation engine."""

from __future__ import annotations

import json
import math
from typing import Any

import numpy as np
from shapely.geometry import Polygon, mapping

from backend.services.counterfactual import run_counterfactual_analysis
from backend.services.ledger import canonicalize_payload, compute_block_hash
from backend.services.spatial import detect_overlaps, evaluate_gmw_baseline
from backend.services.sufficiency import evaluate_sufficiency
from backend.services.verdict import evaluate_verdict

VERDICT_LABELS = ["CONSISTENT", "CONTRADICTED", "NOT YET VERIFIABLE", "DISPUTED"]

_VALIDATION_CACHE: dict[str, Any] | None = None


def _synth_polygon(lon: float, lat: float, w: float = 0.003, h: float = 0.003) -> str:
    hw, hh = w / 2.0, h / 2.0
    poly = Polygon(
        [
            (lon - hw, lat - hh),
            (lon + hw, lat - hh),
            (lon + hw, lat + hh),
            (lon - hw, lat + hh),
            (lon - hw, lat - hh),
        ]
    )
    return json.dumps(mapping(poly))


def _synth_series(
    claim_id: int,
    planting_year: int,
    mode: str,
    rng: np.random.Generator,
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    dates = [f"{y}-{m:02d}" for y in range(2018, 2026) for m in (1, 4, 7, 10)]

    for d in dates:
        y, m = map(int, d.split("-"))
        t = y + (m - 1) / 12.0
        seasonal = 0.02 * math.sin(2 * math.pi * t)
        if mode == "consistent":
            elapsed = max(0.0, t - planting_year)
            gain = 0.28 / (1.0 + math.exp(-1.5 * (elapsed - 1.5))) if elapsed > 0 else 0.0
            ndvi = 0.14 + gain + seasonal + float(rng.normal(0, 0.01))
        elif mode == "preexisting":
            ndvi = 0.58 + seasonal + float(rng.normal(0, 0.01))
        else:
            ndvi = 0.13 + seasonal + float(rng.normal(0, 0.01))
        rows.append(
            {
                "claim_id": claim_id,
                "date": d,
                "plot_type": "claim",
                "control_id": None,
                "ndvi": round(ndvi, 4),
                "mndwi": 0.15,
                "valid_pixel_ratio": 0.9,
            }
        )

    for k in range(5):
        cid = f"SYN-CTRL-{claim_id}-{k}"
        for d in dates:
            y, m = map(int, d.split("-"))
            t = y + (m - 1) / 12.0
            ndvi = 0.14 + 0.02 * math.sin(2 * math.pi * t) + float(rng.normal(0, 0.01))
            rows.append(
                {
                    "claim_id": claim_id,
                    "date": d,
                    "plot_type": "control_pool",
                    "control_id": cid,
                    "ndvi": round(ndvi, 4),
                    "mndwi": 0.28,
                    "valid_pixel_ratio": 0.9,
                }
            )
    return rows


def run_validation_suite() -> dict[str, Any]:
    """Run TideProof's real Python detectors against a deterministic synthetic ground-truth suite."""
    global _VALIDATION_CACHE
    rng = np.random.default_rng(101)

    cases: list[dict[str, Any]] = []
    # 5 genuine restoration trajectories -> CONSISTENT
    for i in range(5):
        cases.append(
            {
                "id": i + 1,
                "claim_code": f"SYN-CON-{i+1}",
                "organization_name": f"Org-{i+1}",
                "claimed_planting_date": "2020-06-01",
                "area_hectares": 12.0 + i,
                "geometry_geojson": _synth_polygon(79.70 + i * 0.02, 11.40),
                "gmw_pre_restoration_cover_pct": 1.5,
                "cloud_cover_pct": 14.0,
                "observation_count": 30,
                "mode": "consistent",
                "expected_verdict": "CONSISTENT",
            }
        )
    # 3 pre-existing canopy + 2 flat NDVI -> CONTRADICTED
    for i in range(3):
        cases.append(
            {
                "id": 10 + i,
                "claim_code": f"SYN-PRE-{i+1}",
                "organization_name": f"Org-Pre-{i+1}",
                "claimed_planting_date": "2021-03-01",
                "area_hectares": 14.0,
                "geometry_geojson": _synth_polygon(79.70 + i * 0.02, 11.44),
                "gmw_pre_restoration_cover_pct": 78.0 + i * 5.0,
                "cloud_cover_pct": 12.0,
                "observation_count": 31,
                "mode": "preexisting",
                "expected_verdict": "CONTRADICTED",
            }
        )
    for i in range(2):
        cases.append(
            {
                "id": 20 + i,
                "claim_code": f"SYN-FLAT-{i+1}",
                "organization_name": f"Org-Flat-{i+1}",
                "claimed_planting_date": "2020-07-01",
                "area_hectares": 10.0,
                "geometry_geojson": _synth_polygon(79.70 + i * 0.02, 11.48),
                "gmw_pre_restoration_cover_pct": 0.0,
                "cloud_cover_pct": 15.0,
                "observation_count": 30,
                "mode": "flat",
                "expected_verdict": "CONTRADICTED",
            }
        )
    # 4 insufficient plots (too young, too small, too cloudy) -> NOT YET VERIFIABLE
    unverifiable_specs = [
        ("SYN-YOUNG-1", "2025-02-01", 8.0, 15.0, 28),
        ("SYN-SMALL-1", "2021-06-01", 0.22, 14.0, 29),
        ("SYN-CLOUD-1", "2021-06-01", 9.0, 68.0, 10),
        ("SYN-CLOUD-2", "2022-01-01", 11.0, 62.0, 12),
    ]
    for idx, (code, pdate, area, cloud, obs) in enumerate(unverifiable_specs):
        cases.append(
            {
                "id": 30 + idx,
                "claim_code": code,
                "organization_name": f"Org-Unv-{idx+1}",
                "claimed_planting_date": pdate,
                "area_hectares": area,
                "geometry_geojson": _synth_polygon(79.70 + idx * 0.02, 11.52),
                "gmw_pre_restoration_cover_pct": 0.0,
                "cloud_cover_pct": cloud,
                "observation_count": obs,
                "mode": "flat",
                "expected_verdict": "NOT YET VERIFIABLE",
            }
        )
    # 4 overlapping claims (2 intersecting pairs) -> DISPUTED
    overlap_coords = [
        ("SYN-DSP-1", "Org-D1", 79.7000, 11.5600),
        ("SYN-DSP-2", "Org-D2", 79.7012, 11.5600),
        ("SYN-DSP-3", "Org-D3", 79.7400, 11.5600),
        ("SYN-DSP-4", "Org-D4", 79.7412, 11.5600),
    ]
    for idx, (code, org, lon, lat) in enumerate(overlap_coords):
        cases.append(
            {
                "id": 40 + idx,
                "claim_code": code,
                "organization_name": org,
                "claimed_planting_date": "2021-01-15",
                "area_hectares": 11.0,
                "geometry_geojson": _synth_polygon(lon, lat),
                "gmw_pre_restoration_cover_pct": 0.0,
                "cloud_cover_pct": 14.0,
                "observation_count": 30,
                "mode": "consistent",
                "expected_verdict": "DISPUTED",
            }
        )

    overlap_map = detect_overlaps(cases)

    confusion: dict[str, dict[str, int]] = {
        exp: {pred: 0 for pred in VERDICT_LABELS} for exp in VERDICT_LABELS
    }
    tp = fp = fn = tn = 0
    overlaps_expected = 0
    overlaps_detected = 0

    for case in cases:
        code = case["claim_code"]
        expected = case["expected_verdict"]
        ov = overlap_map[code]
        gmw_eval = evaluate_gmw_baseline(case)
        suff = evaluate_sufficiency(case)
        ts_rows = _synth_series(case["id"], int(case["claimed_planting_date"][:4]), case["mode"], rng)
        cf = run_counterfactual_analysis(case, ts_rows)
        verdict_res = evaluate_verdict(case, ov, gmw_eval, suff, cf)
        predicted = verdict_res["verdict"]

        confusion[expected][predicted] += 1

        if expected == "DISPUTED":
            overlaps_expected += 1
            if ov["overlap_ids"]:
                overlaps_detected += 1

        # Binary positive = CONSISTENT vs non-CONSISTENT
        if expected == "CONSISTENT" and predicted == "CONSISTENT":
            tp += 1
        elif expected != "CONSISTENT" and predicted == "CONSISTENT":
            fp += 1
        elif expected == "CONSISTENT" and predicted != "CONSISTENT":
            fn += 1
        else:
            tn += 1

    # Synthetic SHA-256 tamper detection test (4 injected silent edits)
    tamper_tests = 4
    tamper_detected = 0
    for t_idx in range(tamper_tests):
        prev = "0" * 64
        ts = "2025-01-01T00:00:00Z"
        role = "Field Officer"
        orig_payload = canonicalize_payload({"claim_id": f"SYN-T-{t_idx}", "area_hectares": 10.0})
        signed_hash = compute_block_hash(prev, orig_payload, ts, role)
        altered_payload = canonicalize_payload({"claim_id": f"SYN-T-{t_idx}", "area_hectares": 35.0})
        recomputed = compute_block_hash(prev, altered_payload, ts, role)
        if recomputed != signed_hash:
            tamper_detected += 1

    precision = round(tp / (tp + fp), 3) if (tp + fp) > 0 else 1.0
    recall = round(tp / (tp + fn), 3) if (tp + fn) > 0 else 1.0
    fpr = round(fp / (fp + tn), 3) if (fp + tn) > 0 else 0.0
    tamper_rate = round((tamper_detected / tamper_tests) * 100.0, 1)
    overlap_rate = round((overlaps_detected / overlaps_expected) * 100.0, 1) if overlaps_expected else 100.0
    overall_accuracy = round(
        (sum(confusion[v][v] for v in VERDICT_LABELS) / len(cases)) * 100.0, 1
    )

    result = {
        "total_cases": len(cases),
        "tamper_tests": tamper_tests,
        "metrics": {
            "precision": precision,
            "recall": recall,
            "false_positive_rate": fpr,
            "overall_accuracy_pct": overall_accuracy,
            "tamper_detection_rate_pct": tamper_rate,
            "overlap_detection_rate_pct": overlap_rate,
        },
        "verdict_labels": VERDICT_LABELS,
        "confusion_matrix": confusion,
        "detectors": [
            {
                "name": "Spatial Overlap Detector (Shapely)",
                "cases_tested": overlaps_expected,
                "detection_rate_pct": overlap_rate,
                "summary": "Detects intersecting claim geometries across different proponents.",
            },
            {
                "name": "Evidence-Sufficiency Gate",
                "cases_tested": 4,
                "detection_rate_pct": round((confusion["NOT YET VERIFIABLE"]["NOT YET VERIFIABLE"] / 4) * 100.0, 1),
                "summary": "Flags young (<14 mo), sub-pixel (<0.4 ha), and cloud-blocked (>55%) plots.",
            },
            {
                "name": "GMW Baseline + Counterfactual DiD",
                "cases_tested": 5,
                "detection_rate_pct": round((confusion["CONTRADICTED"]["CONTRADICTED"] / 5) * 100.0, 1),
                "summary": "Catches pre-existing canopy claims and stagnant/declining mudflat plots.",
            },
            {
                "name": "SHA-256 Tamper-Evident Ledger",
                "cases_tested": tamper_tests,
                "detection_rate_pct": tamper_rate,
                "summary": "Detects 100% of unsigned historical payload alterations via hash chain recomputation.",
            },
        ],
    }
    _VALIDATION_CACHE = result
    return result


def get_cached_validation_summary() -> dict[str, Any]:
    """Return cached validation suite summary or run once if uncached."""
    if _VALIDATION_CACHE is None:
        return run_validation_suite()
    return _VALIDATION_CACHE
