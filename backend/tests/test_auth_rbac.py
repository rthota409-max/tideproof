"""Tests for 2-role auth (registration/login), RBAC enforcement, file uploads, and claim creation."""

from __future__ import annotations

import hashlib
import io
import sys
from pathlib import Path

from fastapi.testclient import TestClient

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.main import app  # noqa: E402

client = TestClient(app)


def _login(username: str, password: str = "tideproof123") -> dict[str, str]:
    resp = client.post("/api/auth/login", json={"username": username, "password": password})
    assert resp.status_code == 200
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def test_registration_and_login_both_roles() -> None:
    bad = client.post("/api/auth/login", json={"username": "verifier", "password": "wrong"})
    assert bad.status_code == 401

    unauth = client.get("/api/auth/me")
    assert unauth.status_code == 401

    for username, expected_role in (
        ("user_shg", "community_user"),
        ("verifier", "verifier_buyer"),
    ):
        headers = _login(username)
        me = client.get("/api/auth/me", headers=headers)
        assert me.status_code == 200
        assert me.json()["user"]["role"] == expected_role

    # Register a new community_user account (unique username per run)
    import time
    uniq_user = f"test_comm_{int(time.time() * 1000)}"
    reg = client.post(
        "/api/auth/register",
        json={
            "username": uniq_user,
            "password": "password123",
            "display_name": "K. Devi",
            "organization": "Killai Collective",
            "role": "community_user",
        },
    )
    assert reg.status_code == 201
    assert reg.json()["user"]["role"] == "community_user"
    assert reg.json()["access_token"]


def test_file_upload_sha256_serving_and_review_rbac() -> None:
    comm_headers = _login("user_shg")
    ver_headers = _login("verifier")

    sample_bytes = b"date,species,count\n2025-02-15,Rhizophora,450\n"
    expected_sha = hashlib.sha256(sample_bytes).hexdigest()

    up = client.post(
        "/api/claims/CLM-2024-015/uploads",
        files={"file": ("field_log.csv", io.BytesIO(sample_bytes), "text/csv")},
        data={
            "category": "village_notebook",
            "capture_date": "2025-02-15",
            "gps_lat": "11.4135",
            "gps_lon": "79.7910",
            "notes": "Quarterly village notebook tally",
        },
        headers=comm_headers,
    )
    assert up.status_code == 200
    up_data = up.json()
    assert up_data["upload"]["file_sha256"] == expected_sha
    assert up_data["ledger_block"]["action"] == "EVIDENCE_FILE_UPLOADED"
    upload_id = up_data["upload"]["id"]

    # Listed in GET /api/claims/{claim_id}/uploads
    listed = client.get("/api/claims/CLM-2024-015/uploads")
    assert listed.status_code == 200
    assert any(u["id"] == upload_id for u in listed.json()["uploads"])

    # Served cleanly via GET /api/uploads/{upload_id}/file
    served = client.get(f"/api/uploads/{upload_id}/file")
    assert served.status_code == 200
    assert served.content == sample_bytes

    # Verifier / Buyer gets 403 when attempting to upload documents
    up_ver = client.post(
        "/api/claims/CLM-2024-015/uploads",
        files={"file": ("verifier_attempt.csv", io.BytesIO(sample_bytes), "text/csv")},
        data={
            "category": "village_notebook",
            "capture_date": "2025-02-15",
            "notes": "Verifier upload attempt",
        },
        headers=ver_headers,
    )
    assert up_ver.status_code == 403
    assert "Document uploads are restricted to Community Users" in up_ver.json()["detail"]

    # Community user gets 403 on verifier-only endpoints
    r_rev_comm = client.post(
        f"/api/uploads/{upload_id}/review",
        json={"review_status": "verified", "reviewer_note": "Self-approve"},
        headers=comm_headers,
    )
    assert r_rev_comm.status_code == 403

    r_signoff_comm = client.post(
        "/api/claims/CLM-2024-002/reconcile-signoff",
        json={"audit_note": "Community attempt"},
        headers=comm_headers,
    )
    assert r_signoff_comm.status_code == 403

    r_tamper_comm = client.post("/api/ledger/simulate-tamper", headers=comm_headers)
    assert r_tamper_comm.status_code == 403

    # Verifier / Buyer succeeds on review & reconcile-signoff
    r_rev_ver = client.post(
        f"/api/uploads/{upload_id}/review",
        json={"review_status": "verified", "reviewer_note": "Matches GPS & log"},
        headers=ver_headers,
    )
    assert r_rev_ver.status_code == 200
    assert r_rev_ver.json()["upload"]["review_status"] == "verified"

    # Ledger verifies cleanly
    verify_resp = client.post("/api/ledger/verify", json={})
    assert verify_resp.status_code == 200
    assert verify_resp.json()["valid"] is True


def test_community_user_submits_new_claim_and_mine_only_scoping() -> None:
    comm_headers = _login("user_shg")
    ver_headers = _login("verifier")

    # Seeded community_user owns 4+ claims, verifier sees all 24+
    mine_before = client.get("/api/claims?mine_only=true", headers=comm_headers)
    assert mine_before.status_code == 200
    before_count = mine_before.json()["total"]
    assert before_count >= 4

    all_before = client.get("/api/claims", headers=ver_headers)
    assert all_before.status_code == 200
    assert all_before.json()["total"] >= 24

    resp = client.post(
        "/api/claims",
        json={
            "site_name": "Pichavaram Creek Plot New",
            "community_name": "Killai SHG",
            "organization_name": "Pichavaram Women's SHG",
            "claimed_planting_date": "2024-12-01",
            "area_hectares": 6.5,
            "sapling_count": 10500,
            "community_notes": "New community planting along eastern tidal creek.",
            "center_lat": 11.4100,
            "center_lon": 79.7620,
        },
        headers=comm_headers,
    )
    assert resp.status_code == 201
    new_code = resp.json()["claim"]["claim_id"]

    # Immediately visible in GET /api/claims/{new_code} and mine_only=true
    detail = client.get(f"/api/claims/{new_code}")
    assert detail.status_code == 200
    d_json = detail.json()
    assert d_json["claim_id"] == new_code

    # Verify non-flat NDVI variance (std > 0.01), realistic control IQR (upper > lower), and cap_reason
    import numpy as np

    ndvis = [pt["claim_ndvi"] for pt in d_json["time_series"]]
    assert float(np.std(ndvis)) > 0.01
    assert any(pt["control_ndvi_iqr"][1] > pt["control_ndvi_iqr"][0] for pt in d_json["time_series"])
    assert d_json["sufficiency_breakdown"]["cap_reason"] is not None
    assert "Capped below 55" in d_json["sufficiency_breakdown"]["cap_reason"]

    mine_after = client.get("/api/claims?mine_only=true", headers=comm_headers)
    assert mine_after.status_code == 200
    assert any(c["claim_id"] == new_code for c in mine_after.json()["claims"])

    # Verifier / Buyer gets 403 when attempting to create a new claim
    ver_create = client.post(
        "/api/claims",
        json={
            "site_name": "Verifier Unauthorized Plot",
            "community_name": "NA",
            "organization_name": "BlueCarbon Due-Diligence",
            "claimed_planting_date": "2024-12-01",
            "area_hectares": 4.0,
            "sapling_count": 5000,
            "community_notes": "Should be rejected.",
        },
        headers=ver_headers,
    )
    assert ver_create.status_code == 403

    # Ledger verifies cleanly after CLAIM_REGISTERED block
    verify_resp = client.post("/api/ledger/verify", json={})
    assert verify_resp.status_code == 200
    assert verify_resp.json()["valid"] is True


def test_verifier_decisions_evidence_requests_and_security_headers() -> None:
    comm_headers = _login("user_shg")
    ver_headers = _login("verifier")

    # Community user cannot record formal decisions or issue evidence requests
    r_dec_comm = client.post(
        "/api/claims/CLM-2024-001/decisions",
        json={"decision": "Verified", "rationale": "Self approval"},
        headers=comm_headers,
    )
    assert r_dec_comm.status_code == 403

    r_req_comm = client.post(
        "/api/claims/CLM-2024-001/evidence-requests",
        json={"requested_item": "Photo", "details": "Need photo"},
        headers=comm_headers,
    )
    assert r_req_comm.status_code == 403

    # Verifier records decision & issues evidence request
    r_dec = client.post(
        "/api/claims/CLM-2024-001/decisions",
        json={"decision": "Verified", "rationale": "Consistent with GMW and DiD trajectory."},
        headers=ver_headers,
    )
    assert r_dec.status_code == 200
    assert r_dec.headers.get("X-Content-Type-Options") == "nosniff"
    assert r_dec.headers.get("X-Frame-Options") == "DENY"

    r_req = client.post(
        "/api/claims/CLM-2024-001/evidence-requests",
        json={"requested_item": "Geotagged transect photo", "details": "Upload north bank photo."},
        headers=ver_headers,
    )
    assert r_req.status_code == 201
    req_id = r_req.json()["evidence_request"]["id"]

    # Community user can mark submitted, cannot mark resolved
    r_sub = client.patch(
        f"/api/claims/CLM-2024-001/evidence-requests/{req_id}",
        json={"status": "submitted", "resolution_note": "Uploaded"},
        headers=comm_headers,
    )
    assert r_sub.status_code == 200
    assert r_sub.json()["evidence_request"]["status"] == "submitted"

    r_res_comm = client.patch(
        f"/api/claims/CLM-2024-001/evidence-requests/{req_id}",
        json={"status": "resolved"},
        headers=comm_headers,
    )
    assert r_res_comm.status_code == 403

    # Verifier can mark resolved
    r_res_ver = client.patch(
        f"/api/claims/CLM-2024-001/evidence-requests/{req_id}",
        json={"status": "resolved", "resolution_note": "Confirmed"},
        headers=ver_headers,
    )
    assert r_res_ver.status_code == 200
    assert r_res_ver.json()["evidence_request"]["status"] == "resolved"
