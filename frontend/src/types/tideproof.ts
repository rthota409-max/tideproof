export type Verdict =
  | "CONSISTENT"
  | "CONTRADICTED"
  | "NOT YET VERIFIABLE"
  | "DISPUTED";

export interface GeoJsonPolygon {
  type: "Polygon" | "MultiPolygon";
  coordinates: number[][][] | number[][][][];
}

export interface ClaimSummary {
  claim_id: string;
  project_name: string;
  proponent: string;
  region: string;
  claimed_area_ha: number;
  planting_year: number;
  verdict: Verdict;
  evidence_sufficiency_score: number;
  overlap_ids: string[];
  priority_score: number;
  centroid: [number, number];
  geometry: GeoJsonPolygon;
}

export interface ClaimsListResponse {
  total: number;
  claims: ClaimSummary[];
}

export interface TimeSeriesPoint {
  date: string;
  claim_ndvi: number;
  control_ndvi_mean: number;
  control_ndvi_iqr: [number, number];
  claim_mndwi: number;
  control_mndwi_mean: number;
  valid_pixel_ratio: number;
}

export interface StatisticalComparison {
  matched_control_count: number;
  pre_planting_ndvi_delta: number;
  post_planting_ndvi_delta: number;
  ndvi_slope_per_year: number;
  control_slope_per_year: number;
  did_effect_size: number;
  delta_claim?: number;
  delta_controls_mean?: number;
  delta_controls_std?: number;
  z_score?: number;
  percentile_rank?: number;
  p_value: number;
  gmw_baseline_overlap_pct: number;
}

export interface SufficiencyBreakdown {
  temporal_coverage: number;
  cloud_free_observation_ratio: number;
  control_twin_match_quality: number;
  spatial_boundary_clarity: number;
  score_0_100?: number;
  explanations?: string[];
}

export interface VerdictExplanation {
  summary: string;
  key_signals: string[];
  caveats: string[];
  evidence_supports?: string[];
  evidence_cannot_establish?: string[];
}

export interface IndicativeCarbon {
  estimate_tco2e_low: number;
  estimate_tco2e_mid: number;
  estimate_tco2e_high: number;
  unit: string;
  assumptions: string[];
  uncertainty_note: string;
}

export interface ClaimDetail extends ClaimSummary {
  community_name?: string;
  claimed_planting_date?: string;
  evidence_sufficiency_score_100?: number;
  primary_audit_reason?: string;
  time_series: TimeSeriesPoint[];
  statistical_comparison: StatisticalComparison;
  sufficiency_breakdown: SufficiencyBreakdown;
  verdict_explanation: VerdictExplanation;
  indicative_carbon: IndicativeCarbon;
}

export interface GmwFeature {
  type: "Feature";
  properties: {
    gmw_id: string;
    baseline_year: number;
    area_ha: number;
  };
  geometry: GeoJsonPolygon;
}

export interface GmwFeatureCollection {
  type: "FeatureCollection";
  metadata: {
    source: string;
    baseline_year: number;
    crs: string;
  };
  features: GmwFeature[];
}

export interface AuditFilters {
  verdicts?: Verdict[];
  regions?: string[];
  min_area_ha?: number;
  include_overlaps_only?: boolean;
}

export interface AuditPrioritizeRequest {
  budget_count: number;
  filters?: AuditFilters;
}

export interface RankedAuditClaim {
  rank: number;
  claim_id: string;
  project_name: string;
  region: string;
  verdict: Verdict;
  priority_score: number;
  evidence_sufficiency_score: number;
  claimed_area_ha: number;
  overlap_ids: string[];
  primary_audit_reason: string;
}

export interface VerificationValueSummary {
  total_eligible_area_ha: number;
  selected_area_ha: number;
  area_coverage_pct: number;
  high_risk_claims_captured: number;
  estimated_at_risk_tco2e_mid: number;
  summary_note: string;
}

export interface AuditPrioritizeResponse {
  budget_count: number;
  total_eligible_claims: number;
  ranked_claims: RankedAuditClaim[];
  verification_value_summary: VerificationValueSummary;
}
