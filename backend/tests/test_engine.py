"""Tests for TideProof spatial, sufficiency, counterfactual, verdict, audit, and API layers."""

from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.main import app  # noqa: E402
from backend.services.evaluator import evaluate_all_claims  # noqa: E402

client = TestClient(app)


def test_all_four_verdicts_present() -> None:
    evaluated = evaluate_all_claims()
    assert len(evaluated) >= 24
    verdicts = {c["verdict"] for c in evaluated}
    assert verdicts == {"CONSISTENT", "CONTRADICTED", "NOT YET VERIFIABLE", "DISPUTED"}

    by_id = {c["claim_id"]: c for c in evaluated}
    assert by_id["CLM-2024-001"]["verdict"] == "CONSISTENT"
    assert by_id["CLM-2024-009"]["verdict"] == "CONTRADICTED"
    assert by_id["CLM-2024-012"]["verdict"] == "CONTRADICTED"
    assert by_id["CLM-2024-015"]["verdict"] == "NOT YET VERIFIABLE"
    assert by_id["CLM-2024-017"]["verdict"] == "NOT YET VERIFIABLE"
    assert by_id["CLM-2024-019"]["verdict"] == "NOT YET VERIFIABLE"
    assert by_id["CLM-2024-021"]["verdict"] == "DISPUTED"
    assert by_id["CLM-2024-023"]["verdict"] == "DISPUTED"


def test_spatial_overlap_detection() -> None:
    evaluated = evaluate_all_claims()
    by_id = {c["claim_id"]: c for c in evaluated}
    assert by_id["CLM-2024-021"]["overlap_ids"] == ["CLM-2024-022"]
    assert by_id["CLM-2024-022"]["overlap_ids"] == ["CLM-2024-021"]
    assert by_id["CLM-2024-023"]["overlap_ids"] == ["CLM-2024-024"]
    assert by_id["CLM-2024-024"]["overlap_ids"] == ["CLM-2024-023"]
    assert by_id["CLM-2024-001"]["overlap_ids"] == []


def test_counterfactual_matching_and_sufficiency() -> None:
    evaluated = evaluate_all_claims()
    by_id = {c["claim_id"]: c for c in evaluated}

    consistent = by_id["CLM-2024-001"]
    stats = consistent["statistical_comparison"]
    assert stats["matched_control_count"] == 5
    assert stats["did_effect_size"] >= 0.15
    assert stats["z_score"] >= 1.5
    assert 0.0 <= stats["percentile_rank"] <= 100.0
    assert consistent["sufficiency_breakdown"]["score_0_100"] >= 55.0

    # Unverifiable cases must fail sufficiency (< 55)
    for uid in ("CLM-2024-015", "CLM-2024-017", "CLM-2024-019"):
        assert by_id[uid]["sufficiency_breakdown"]["score_0_100"] < 55.0


def test_verdict_explanations_and_carbon_bounds() -> None:
    evaluated = evaluate_all_claims()
    for claim in evaluated:
        exp = claim["verdict_explanation"]
        assert len(exp["evidence_supports"]) >= 1
        assert len(exp["evidence_cannot_establish"]) >= 1
        carbon = claim["indicative_carbon"]
        assert carbon["unit"] == "tCO2e"
        if claim["verdict"] == "CONSISTENT":
            assert carbon["status"] == "indicative"
            assert carbon["estimate_tco2e_low"] <= carbon["estimate_tco2e_mid"] <= carbon["estimate_tco2e_high"]
        else:
            assert carbon["status"] == "withheld"
            assert carbon["estimate_tco2e_low"] is None
            assert carbon["withheld_reason"]
        assert "disturbance_recovery" in claim
        if claim["disturbance_recovery"].get("status") == "insufficient_data":
            assert claim["disturbance_recovery"]["survival_pct_low"] is None
            assert claim["disturbance_recovery"]["survival_pct_high"] is None
        else:
            assert claim["disturbance_recovery"]["survival_pct_low"] < claim["disturbance_recovery"]["survival_pct_high"]


def test_api_claims_and_detail_endpoints() -> None:
    resp = client.get("/api/claims")
    assert resp.status_code == 200
    body = resp.json()
    assert body["total"] >= 24
    assert len(body["claims"]) == body["total"]
    sample = body["claims"][0]
    for key in (
        "claim_id",
        "project_name",
        "proponent",
        "region",
        "claimed_area_ha",
        "planting_year",
        "verdict",
        "evidence_sufficiency_score",
        "overlap_ids",
        "priority_score",
        "centroid",
        "geometry",
    ):
        assert key in sample

    detail_resp = client.get("/api/claims/CLM-2024-001")
    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    assert len(detail["time_series"]) == 32
    assert "statistical_comparison" in detail
    assert "sufficiency_breakdown" in detail
    assert "verdict_explanation" in detail
    assert "indicative_carbon" in detail

    missing_resp = client.get("/api/claims/CLM-999")
    assert missing_resp.status_code == 404


def test_api_gmw_layer_endpoint() -> None:
    resp = client.get("/api/layers/gmw")
    assert resp.status_code == 200
    body = resp.json()
    assert body["type"] == "FeatureCollection"
    assert len(body["features"]) == 8
    assert body["metadata"]["crs"] == "EPSG:4326"


def test_api_audit_prioritize_endpoint() -> None:
    resp = client.post(
        "/api/audit/prioritize",
        json={
            "budget_count": 5,
            "filters": {
                "verdicts": ["CONTRADICTED", "DISPUTED", "NOT YET VERIFIABLE"],
                "regions": [],
                "min_area_ha": 1.0,
                "include_overlaps_only": False,
            },
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["budget_count"] == 5
    assert len(body["ranked_claims"]) == 5
    scores = [c["priority_score"] for c in body["ranked_claims"]]
    assert scores == sorted(scores, reverse=True)
    assert body["verification_value_summary"]["area_coverage_pct"] > 0.0

    bad_resp = client.post("/api/audit/prioritize", json={"budget_count": 0})
    assert bad_resp.status_code == 422

    # Ensure budget_count > 10 is honored without silent capping
    resp_13 = client.post("/api/audit/prioritize", json={"budget_count": 13})
    assert resp_13.status_code == 200
    assert len(resp_13.json()["ranked_claims"]) == 13


def test_source_reconciliation_discrepancies() -> None:
    detail_resp = client.get("/api/claims/CLM-2024-002")
    assert detail_resp.status_code == 200
    rec = detail_resp.json()["source_reconciliation"]
    assert len(rec["sources"]) == 3
    assert rec["has_any_discrepancy"] is True
    assert rec["discrepancies"]["area"] is True
    assert rec["discrepancies"]["sapling_count"] is True
    assert len(rec["rationale"]) == 3


def _auditor_headers() -> dict[str, str]:
    res = client.post("/api/auth/login", json={"username": "verifier", "password": "tideproof123"})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_sha256_ledger_tamper_and_reset() -> None:
    headers = _auditor_headers()
    clean = client.get("/api/ledger")
    assert clean.status_code == 200
    assert clean.json()["valid"] is True
    assert clean.json()["total_blocks"] >= 28
    head_hash = clean.json()["latest_block_hash"]

    # Anchored hash verification (matching vs mismatched)
    anchor_ok = client.post("/api/ledger/verify", json={"anchored_hash": head_hash})
    assert anchor_ok.status_code == 200
    assert anchor_ok.json()["valid"] is True
    assert anchor_ok.json()["anchor_status"] == "matched"

    anchor_bad = client.post("/api/ledger/verify", json={"anchored_hash": "deadbeef" * 8})
    assert anchor_bad.status_code == 200
    assert anchor_bad.json()["valid"] is False
    assert anchor_bad.json()["anchor_status"] == "mismatch"

    tampered = client.post("/api/ledger/simulate-tamper", json={"block_index": 3}, headers=headers)
    assert tampered.status_code == 200
    body = tampered.json()
    assert body["valid"] is False
    assert 3 in body["tampered_block_indices"]
    assert 3 in body["broken_block_indices"]
    assert len(body["broken_block_indices"]) > 1

    verified = client.post("/api/ledger/verify")
    assert verified.status_code == 200
    assert verified.json()["valid"] is False

    restored = client.post("/api/ledger/reset", headers=headers)
    assert restored.status_code == 200
    assert restored.json()["valid"] is True
    assert restored.json()["broken_block_indices"] == []


def test_validation_stress_suite_confusion_matrix() -> None:
    resp = client.post("/api/validation/run")
    assert resp.status_code == 200
    body = resp.json()
    assert body["total_cases"] == 160
    assert body["tamper_tests"] == 15
    metrics = body["metrics"]
    assert metrics["precision"] >= 0.85
    assert metrics["recall"] >= 0.85
    assert len(metrics["precision_ci_95"]) == 2
    assert len(metrics["recall_ci_95"]) == 2
    assert len(metrics["f1_ci_95"]) == 2
    assert metrics["tamper_detection_rate_pct"] == 100.0
    assert metrics["overlap_detection_rate_pct"] == 100.0
    assert len(body["known_failure_modes"]) >= 2
    cm = body["confusion_matrix"]
    assert cm["DISPUTED"]["DISPUTED"] == 40


def test_spatial_sliver_below_0_1_ha_ignored() -> None:
    from backend.services.spatial import detect_overlaps

    # ~111m x 111m square (~1.23 ha) and a second overlapping by ~0.04 ha (< 0.1 ha sliver)
    poly_a = {
        "type": "Polygon",
        "coordinates": [[[79.8000, 11.4000], [79.8010, 11.4000], [79.8010, 11.4010], [79.8000, 11.4010], [79.8000, 11.4000]]],
    }
    poly_sliver = {
        "type": "Polygon",
        "coordinates": [[[79.80096, 11.4000], [79.80196, 11.4000], [79.80196, 11.4010], [79.80096, 11.4010], [79.80096, 11.4000]]],
    }
    res_sliver = detect_overlaps([
        {"claim_code": "A", "organization_name": "OrgA", "geometry_geojson": poly_a},
        {"claim_code": "B", "organization_name": "OrgB", "geometry_geojson": poly_sliver},
    ])
    assert res_sliver["A"]["overlap_ids"] == []
    assert res_sliver["B"]["overlap_ids"] == []

    # Larger overlap (~0.5 ha >= 0.1 ha) must still be flagged
    poly_real = {
        "type": "Polygon",
        "coordinates": [[[79.8005, 11.4000], [79.8015, 11.4000], [79.8015, 11.4010], [79.8005, 11.4010], [79.8005, 11.4000]]],
    }
    res_real = detect_overlaps([
        {"claim_code": "A", "organization_name": "OrgA", "geometry_geojson": poly_a},
        {"claim_code": "C", "organization_name": "OrgC", "geometry_geojson": poly_real},
    ])
    assert res_real["A"]["overlap_ids"] == ["C"]
    assert res_real["A"]["total_overlap_ha"] >= 0.1


def test_mndwi_high_tide_filtering_in_counterfactual() -> None:
    from backend.services.counterfactual import run_counterfactual_analysis

    claim = {"claimed_planting_date": "2022-01-01", "data_origin": "synthetic"}
    ts_rows = [
        {"plot_type": "claim", "control_id": None, "date": "2021-01", "ndvi": 0.12, "mndwi": 0.10, "data_origin": "synthetic"},
        {"plot_type": "claim", "control_id": None, "date": "2021-07", "ndvi": 0.14, "mndwi": 0.12, "data_origin": "synthetic"},
        {"plot_type": "claim", "control_id": None, "date": "2023-01", "ndvi": 0.35, "mndwi": 0.05, "data_origin": "synthetic"},
        # High-tide submerged pass (mndwi = 0.45 > 0.30) with depressed ndvi = -0.15
        {"plot_type": "claim", "control_id": None, "date": "2023-07", "ndvi": -0.15, "mndwi": 0.45, "data_origin": "synthetic"},
        {"plot_type": "control_pool", "control_id": "C1", "date": "2021-01", "ndvi": 0.12, "mndwi": 0.10, "data_origin": "synthetic"},
        {"plot_type": "control_pool", "control_id": "C1", "date": "2021-07", "ndvi": 0.13, "mndwi": 0.11, "data_origin": "synthetic"},
        {"plot_type": "control_pool", "control_id": "C1", "date": "2023-01", "ndvi": 0.14, "mndwi": 0.10, "data_origin": "synthetic"},
        {"plot_type": "control_pool", "control_id": "C1", "date": "2023-07", "ndvi": 0.14, "mndwi": 0.11, "data_origin": "synthetic"},
    ]
    res = run_counterfactual_analysis(claim, ts_rows, n_neighbors=1)
    assert res["high_tide_passes_filtered"] == 1
    # post_claim_mean should be 0.35 (excluding -0.15), pre_claim_mean = 0.13 -> delta_claim = 0.22
    assert abs(res["delta_claim"] - 0.22) < 0.01
    assert "1 high-tide pass" in res["tidal_water_check_note"]


def test_seeded_map_geometric_invariants() -> None:
    import json
    from shapely.geometry import shape
    from backend.database import get_connection
    from backend.services.spatial import detect_overlaps

    evaluated = evaluate_all_claims()
    claims_27 = [c for c in evaluated if not c["claim_id"].startswith("CLM-2025-")]
    assert len(claims_27) == 27

    # 1. Exactly the 2 intentional disputed pairs (4 claims) have Shapely overlap >= 0.1 ha and DISPUTED verdict
    disputed = [c for c in claims_27 if c["verdict"] == "DISPUTED"]
    assert {c["claim_id"] for c in disputed} == {
        "CLM-2024-021",
        "CLM-2024-022",
        "CLM-2024-023",
        "CLM-2024-024",
    }

    # 2. Every non-disputed claim pair has zero geometric intersection
    allowed_pairs = {("CLM-2024-021", "CLM-2024-022"), ("CLM-2024-023", "CLM-2024-024")}
    polys = [(c["claim_id"], c["verdict"], c["centroid"], shape(c["geometry"])) for c in claims_27]
    for i in range(len(polys)):
        for j in range(i + 1, len(polys)):
            a_id, _, _, pa = polys[i]
            b_id, _, _, pb = polys[j]
            pair = tuple(sorted([a_id, b_id]))
            if pair in allowed_pairs:
                assert pa.intersects(pb)
                continue
            assert not pa.intersects(pb), f"Unexpected intersection: {a_id} <-> {b_id}"

    # 3. Zero CONSISTENT or NOT YET VERIFIABLE claims intersect any gmw_baseline polygon
    with get_connection() as conn:
        gmws = [
            (r["gmw_id"], shape(json.loads(r["geometry_geojson"])))
            for r in conn.execute("SELECT gmw_id, geometry_geojson FROM gmw_baseline").fetchall()
        ]
    for cid, verdict, _, p in polys:
        if verdict in ("CONSISTENT", "NOT YET VERIFIABLE"):
            for gid, g in gmws:
                assert not p.intersects(g), f"{cid} ({verdict}) intersects {gid}"

    # 4. Zero claim centroids fall inside the northern lagoon water exclusion box or open ocean
    for cid, _, (lon, lat), _ in polys:
        assert not (lat > 11.4255 and lon > 79.7810), f"{cid} centroid in northern lagoon: ({lon}, {lat})"
        assert lon <= 79.8045, f"{cid} centroid in open ocean: ({lon}, {lat})"

    # Also verify Gate 1 dynamic override on synthetic overlapping pair of different orgs
    ov = detect_overlaps([
        {"claim_code": "X1", "organization_name": "Org1", "geometry_geojson": claims_27[0]["geometry"]},
        {"claim_code": "X2", "organization_name": "Org2", "geometry_geojson": claims_27[0]["geometry"]},
    ])
    assert ov["X1"]["overlap_ids"] == ["X2"]
