"""Counterfactual verification engine using NearestNeighbors and Difference-in-Differences."""

from __future__ import annotations

from collections import defaultdict
from typing import Any

import numpy as np
from scipy.stats import norm
from sklearn.neighbors import NearestNeighbors
from sklearn.preprocessing import StandardScaler

HIGH_TIDE_MNDWI_THRESHOLD = 0.30


def _filter_high_tide(pts: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], int]:
    """Exclude extreme high-tide submerged passes (MNDWI > 0.30) from vegetation NDVI math."""
    kept = [r for r in pts if float(r["mndwi"]) <= HIGH_TIDE_MNDWI_THRESHOLD]
    if not kept:
        return pts, 0
    return kept, len(pts) - len(kept)


def _clean_float(val: float, decimals: int = 4) -> float:
    """Round float and snap near-zero values (< 0.005) to 0.0 to avoid '-0.00' in UI."""
    if abs(val) < 0.005:
        return 0.0
    rounded = round(float(val), decimals)
    return 0.0 if rounded == 0.0 else rounded


def _date_to_year_frac(ym: str) -> float:
    """Convert YYYY-MM string to fractional year."""
    year, month = map(int, ym.split("-"))
    return year + (month - 1) / 12.0


def _linear_slope(dates: list[str], values: list[float]) -> float:
    """Compute ordinary least-squares slope per year."""
    if len(dates) < 2:
        return 0.0
    x = np.array([_date_to_year_frac(d) for d in dates], dtype=np.float64)
    y = np.array(values, dtype=np.float64)
    if np.ptp(x) == 0.0:
        return 0.0
    slope, _ = np.polyfit(x, y, 1)
    return float(slope)


def _compute_features(dates: list[str], ndvis: list[float], mndwis: list[float]) -> np.ndarray:
    """Extract [baseline_ndvi, baseline_mndwi, pre_trend_per_year] feature vector."""
    return np.array(
        [
            float(np.mean(ndvis)) if ndvis else 0.0,
            float(np.mean(mndwis)) if mndwis else 0.0,
            _linear_slope(dates, ndvis),
        ],
        dtype=np.float64,
    )


def run_counterfactual_analysis(
    claim: dict[str, Any],
    ts_rows: list[dict[str, Any]],
    n_neighbors: int = 5,
) -> dict[str, Any]:
    """Match claim against closest coastal control patches and compute DiD statistics."""
    planting_ym = claim["claimed_planting_date"][:7]
    claim_origin = claim.get("data_origin", "synthetic")

    claim_pts: list[dict[str, Any]] = []
    controls: dict[str, list[dict[str, Any]]] = defaultdict(list)

    for row in ts_rows:
        row_origin = row.get("data_origin", "synthetic")
        if row_origin != claim_origin:
            continue
        if row["plot_type"] == "claim":
            claim_pts.append(row)
        elif row["plot_type"] == "control_pool" and row["control_id"]:
            controls[row["control_id"]].append(row)

    claim_pts.sort(key=lambda r: r["date"])
    for cid in controls:
        controls[cid].sort(key=lambda r: r["date"])

    # Partition pre- and post-restoration windows
    pre_claim = [r for r in claim_pts if r["date"] <= planting_ym]
    post_claim = [r for r in claim_pts if r["date"] > planting_ym]
    if not pre_claim:
        pre_claim = claim_pts[:4]
    if not post_claim:
        post_claim = claim_pts[-2:]

    claim_feat = _compute_features(
        [r["date"] for r in pre_claim],
        [float(r["ndvi"]) for r in pre_claim],
        [float(r["mndwi"]) for r in pre_claim],
    )

    control_ids = sorted(controls.keys())
    control_feats: list[np.ndarray] = []
    for cid in control_ids:
        pts = controls[cid]
        pre_c = [r for r in pts if r["date"] <= planting_ym] or pts[:4]
        control_feats.append(
            _compute_features(
                [r["date"] for r in pre_c],
                [float(r["ndvi"]) for r in pre_c],
                [float(r["mndwi"]) for r in pre_c],
            )
        )

    # Standardize features and find nearest environmental control twins
    k = min(n_neighbors, len(control_ids))
    if k > 0:
        feat_matrix = np.vstack(control_feats)
        scaler = StandardScaler()
        scaled_controls = scaler.fit_transform(feat_matrix)
        scaled_claim = scaler.transform(claim_feat.reshape(1, -1))
        nn = NearestNeighbors(n_neighbors=k, metric="euclidean")
        nn.fit(scaled_controls)
        _, indices = nn.kneighbors(scaled_claim)
        matched_ids = [control_ids[idx] for idx in indices[0]]
    else:
        matched_ids = []

    # Difference-in-Differences (DiD) calculation (with high-tide MNDWI > 0.30 filtering)
    pre_claim_valid, pre_claim_filtered = _filter_high_tide(pre_claim)
    post_claim_valid, post_claim_filtered = _filter_high_tide(post_claim)
    high_tide_passes_filtered = pre_claim_filtered + post_claim_filtered

    pre_claim_mean = float(np.mean([r["ndvi"] for r in pre_claim_valid]))
    post_claim_mean = float(np.mean([r["ndvi"] for r in post_claim_valid]))
    delta_claim = post_claim_mean - pre_claim_mean

    matched_deltas: list[float] = []
    matched_pre_means: list[float] = []
    matched_post_means: list[float] = []
    matched_post_slopes: list[float] = []
    control_high_tide_filtered = 0

    for cid in matched_ids:
        pts = controls[cid]
        pre_c_raw = [r for r in pts if r["date"] <= planting_ym] or pts[:4]
        post_c_raw = [r for r in pts if r["date"] > planting_ym] or pts[-2:]
        pre_c, pre_c_flt = _filter_high_tide(pre_c_raw)
        post_c, post_c_flt = _filter_high_tide(post_c_raw)
        control_high_tide_filtered += pre_c_flt + post_c_flt
        pre_m = float(np.mean([r["ndvi"] for r in pre_c]))
        post_m = float(np.mean([r["ndvi"] for r in post_c]))
        matched_pre_means.append(pre_m)
        matched_post_means.append(post_m)
        matched_deltas.append(post_m - pre_m)
        matched_post_slopes.append(
            _linear_slope([r["date"] for r in post_c], [float(r["ndvi"]) for r in post_c])
        )

    delta_controls_mean = float(np.mean(matched_deltas)) if matched_deltas else 0.0
    delta_controls_std = (
        float(np.std(matched_deltas, ddof=1)) if len(matched_deltas) >= 2 else 0.02
    )
    did_effect = delta_claim - delta_controls_mean
    z_score = did_effect / max(delta_controls_std, 0.015)
    p_value = float(np.clip(2.0 * norm.sf(abs(z_score)), 0.0001, 1.0))

    # Percentile rank against full control pool deltas
    all_deltas: list[float] = []
    for cid in control_ids:
        pts = controls[cid]
        pre_c, _ = _filter_high_tide([r for r in pts if r["date"] <= planting_ym] or pts[:4])
        post_c, _ = _filter_high_tide([r for r in pts if r["date"] > planting_ym] or pts[-2:])
        all_deltas.append(
            float(np.mean([r["ndvi"] for r in post_c])) - float(np.mean([r["ndvi"] for r in pre_c]))
        )
    percentile_rank = (
        float(np.mean([delta_claim > d for d in all_deltas]) * 100.0) if all_deltas else 50.0
    )

    claim_post_slope = _linear_slope(
        [r["date"] for r in post_claim_valid], [float(r["ndvi"]) for r in post_claim_valid]
    )
    control_post_slope = float(np.mean(matched_post_slopes)) if matched_post_slopes else 0.0

    # Assemble aligned quarterly time series for API response
    matched_by_date: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for cid in matched_ids:
        for pt in controls[cid]:
            matched_by_date[pt["date"]].append(pt)

    aligned_series: list[dict[str, Any]] = []
    for pt in claim_pts:
        dt = pt["date"]
        c_pts = matched_by_date.get(dt, [])
        c_ndvis = [float(x["ndvi"]) for x in c_pts]
        c_mndwis = [float(x["mndwi"]) for x in c_pts]
        if c_ndvis:
            q25, q75 = np.percentile(c_ndvis, [25, 75])
            ctrl_ndvi_mean = round(float(np.mean(c_ndvis)), 4)
            ctrl_ndvi_iqr = [round(float(q25), 4), round(float(q75), 4)]
            ctrl_mndwi_mean = round(float(np.mean(c_mndwis)), 4)
        else:
            ctrl_ndvi_mean = 0.0
            ctrl_ndvi_iqr = [0.0, 0.0]
            ctrl_mndwi_mean = 0.0

        aligned_series.append(
            {
                "date": dt,
                "claim_ndvi": round(float(pt["ndvi"]), 4),
                "control_ndvi_mean": ctrl_ndvi_mean,
                "control_ndvi_iqr": ctrl_ndvi_iqr,
                "claim_mndwi": round(float(pt["mndwi"]), 4),
                "control_mndwi_mean": ctrl_mndwi_mean,
                "valid_pixel_ratio": round(float(pt.get("valid_pixel_ratio", 0.9)), 4),
            }
        )

    pre_ctrl_mean = float(np.mean(matched_pre_means)) if matched_pre_means else pre_claim_mean
    post_ctrl_mean = float(np.mean(matched_post_means)) if matched_post_means else post_claim_mean

    return {
        "matched_control_ids": matched_ids,
        "matched_control_count": len(matched_ids),
        "delta_claim": _clean_float(delta_claim, 4),
        "delta_controls_mean": _clean_float(delta_controls_mean, 4),
        "delta_controls_std": _clean_float(delta_controls_std, 4),
        "did_effect_size": _clean_float(did_effect, 4),
        "z_score": _clean_float(float(z_score), 2),
        "percentile_rank": round(percentile_rank, 1),
        "p_value": round(p_value, 4),
        "pre_planting_ndvi_delta": _clean_float(pre_claim_mean - pre_ctrl_mean, 4),
        "post_planting_ndvi_delta": _clean_float(post_claim_mean - post_ctrl_mean, 4),
        "ndvi_slope_per_year": _clean_float(claim_post_slope, 4),
        "control_slope_per_year": _clean_float(control_post_slope, 4),
        "tidal_filter_threshold_mndwi": HIGH_TIDE_MNDWI_THRESHOLD,
        "high_tide_passes_filtered": high_tide_passes_filtered,
        "control_high_tide_passes_filtered": control_high_tide_filtered,
        "tidal_water_check_note": (
            f"Matched on baseline MNDWI; {high_tide_passes_filtered} high-tide "
            f"{'pass' if high_tide_passes_filtered == 1 else 'passes'} "
            f"(MNDWI > {HIGH_TIDE_MNDWI_THRESHOLD:.2f}) filtered"
        ),
        "time_series": aligned_series,
    }
