"""Evidence-sufficiency gate evaluating data quality and observability prior to verdicting."""

from __future__ import annotations

from datetime import date
from typing import Any

SUFFICIENCY_THRESHOLD_0_100 = 55.0
MIN_AGE_MONTHS = 14.0
MIN_PLOT_HECTARES = 0.4
MAX_CLOUD_COVER_PCT = 50.0
MIN_OBSERVATIONS = 18


def _months_between(start_iso: str, end_iso: str) -> float:
    """Compute approximate elapsed months between two YYYY-MM-DD dates."""
    s_year, s_month, s_day = map(int, start_iso.split("-"))
    e_year, e_month, e_day = map(int, end_iso.split("-"))
    d1 = date(s_year, s_month, s_day)
    d2 = date(e_year, e_month, e_day)
    return round(max(0.0, (d2 - d1).days / 30.4375), 1)


def evaluate_sufficiency(
    claim: dict[str, Any],
    reference_date: str = "2025-10-01",
) -> dict[str, Any]:
    """Calculate a transparent 0-100 evidence_sufficiency_score and factor breakdown.

    Factors (25 points each):
      1. Plot size vs. 10m Sentinel-2 pixels (`area_hectares`)
      2. Restoration age in months (`claimed_planting_date` -> `reference_date`)
      3. Clear-sky ratio (`100 - cloud_cover_pct`)
      4. Valid observation density (`observation_count` out of 32 quarterly epochs)
    """
    area_ha = float(claim["area_hectares"])
    cloud_pct = float(claim["cloud_cover_pct"])
    obs_count = int(claim["observation_count"])
    age_months = _months_between(claim["claimed_planting_date"], reference_date)

    # 1. Plot size vs 10m pixels (1 ha = 100 Sentinel-2 10m pixels)
    pixel_count = int(round(area_ha * 100))
    if area_ha < MIN_PLOT_HECTARES:
        size_pts = max(3.0, (area_ha / MIN_PLOT_HECTARES) * 10.0)
        size_msg = (
            f"Plot area ({area_ha:.2f} ha, ~{pixel_count} Sentinel-2 10m pixels) is below the "
            f"{MIN_PLOT_HECTARES} ha minimum; mixed-pixel edge effects dominate."
        )
    else:
        size_pts = min(25.0, 15.0 + (min(area_ha, 20.0) / 20.0) * 10.0)
        size_msg = (
            f"Plot area ({area_ha:.2f} ha, ~{pixel_count} Sentinel-2 10m pixels) provides "
            f"sufficient interior pixels for spectral averaging."
        )

    # 2. Restoration age (months)
    if age_months < MIN_AGE_MONTHS:
        age_pts = max(3.0, (age_months / MIN_AGE_MONTHS) * 11.0)
        age_msg = (
            f"Only {age_months:.1f} months elapsed since planting ({claim['claimed_planting_date']}); "
            f"under the {int(MIN_AGE_MONTHS)}-month minimum for canopy emergence."
        )
    else:
        age_pts = min(25.0, 14.0 + (min(age_months - MIN_AGE_MONTHS, 36.0) / 36.0) * 11.0)
        age_msg = (
            f"{age_months:.1f} months elapsed since planting ({claim['claimed_planting_date']}), "
            f"providing an adequate post-restoration window."
        )

    # 3. Cloud cover percentage
    clear_ratio = max(0.0, 1.0 - (cloud_pct / 100.0))
    if cloud_pct > MAX_CLOUD_COVER_PCT:
        cloud_pts = max(2.0, clear_ratio * 18.0)
        cloud_msg = (
            f"Heavy cloud cover ({cloud_pct:.1f}% > {int(MAX_CLOUD_COVER_PCT)}% limit) "
            f"severely degrades optical time-series reliability."
        )
    else:
        cloud_pts = min(25.0, 10.0 + clear_ratio * 15.0)
        cloud_msg = f"Cloud cover is low-to-moderate ({cloud_pct:.1f}%), yielding clear optical composites."

    # 4. Valid observation count
    is_real_s2 = claim.get("data_origin") == "real_sentinel2"
    min_obs = 8 if is_real_s2 else MIN_OBSERVATIONS
    denom_obs = 14.0 if is_real_s2 else 32.0
    obs_ratio = min(1.0, obs_count / denom_obs)
    if obs_count < min_obs:
        obs_pts = max(3.0, obs_ratio * 20.0)
        obs_msg = (
            f"Only {obs_count} valid observations available (minimum {min_obs} required)."
        )
    else:
        obs_pts = min(25.0, 12.0 + obs_ratio * 13.0)
        obs_msg = f"{obs_count} valid Sentinel-2 observations support stable trend estimation."

    raw_score = size_pts + age_pts + cloud_pts + obs_pts
    # Hard gate cap: if any critical observability criterion fails, keep score below threshold (55)
    failed_reasons: list[str] = []
    if age_months < MIN_AGE_MONTHS:
        failed_reasons.append(f"restoration age ({age_months:.1f} mo < {int(MIN_AGE_MONTHS)} mo)")
    if area_ha < MIN_PLOT_HECTARES:
        failed_reasons.append(f"plot size ({area_ha:.2f} ha < {MIN_PLOT_HECTARES} ha)")
    if cloud_pct > MAX_CLOUD_COVER_PCT:
        failed_reasons.append(f"cloud cover ({cloud_pct:.1f}% > {int(MAX_CLOUD_COVER_PCT)}%)")
    if obs_count < min_obs:
        failed_reasons.append(f"valid observations ({obs_count} < {min_obs})")

    gate_failed = len(failed_reasons) > 0
    score_0_100 = round(min(raw_score, 52.0) if gate_failed else min(raw_score, 100.0), 1)
    score_normalized = round(score_0_100 / 100.0, 2)
    cap_reason = (
        f"Capped below 55: {', '.join(failed_reasons)} — too limited for optical verification."
        if gate_failed and raw_score > 52.0
        else None
    )

    return {
        "score_0_100": score_0_100,
        "evidence_sufficiency_score": score_normalized,
        "is_sufficient": score_0_100 >= SUFFICIENCY_THRESHOLD_0_100,
        "age_months": age_months,
        "cap_reason": cap_reason,
        "breakdown": {
            "temporal_coverage": round(age_pts / 25.0, 2),
            "cloud_free_observation_ratio": round(cloud_pts / 25.0, 2),
            "control_twin_match_quality": round(obs_pts / 25.0, 2),
            "spatial_boundary_clarity": round(size_pts / 25.0, 2),
        },
        "explanations": [size_msg, age_msg, cloud_msg, obs_msg],
    }
