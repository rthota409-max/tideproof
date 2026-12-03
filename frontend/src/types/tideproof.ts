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
  owner_username?: string | null;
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
  pending_uploads_count?: number;
  total_uploads_count?: number;
  data_origin?: string;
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
  tidal_filter_threshold_mndwi?: number;
  high_tide_passes_filtered?: number;
  control_high_tide_passes_filtered?: number;
  tidal_water_check_note?: string;
}

export interface SufficiencyBreakdown {
  temporal_coverage: number;
  cloud_free_observation_ratio: number;
  control_twin_match_quality: number;
  spatial_boundary_clarity: number;
  score_0_100?: number;
  cap_reason?: string | null;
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
  status?: "indicative" | "withheld";
  withheld_reason?: string | null;
  estimate_tco2e_low: number | null;
  estimate_tco2e_mid: number | null;
  estimate_tco2e_high: number | null;
  unit: string;
  assumptions: string[];
  uncertainty_note: string;
}

export interface StormEvent {
  event_id: string;
  label: string;
  quarter: string;
  post_quarter: string;
  recovery_quarter: string;
  context: string;
}

export interface DisturbanceRecovery {
  status?: "ok" | "insufficient_data";
  events: StormEvent[];
  evaluated_event: string;
  pre_storm_ndvi: number | null;
  post_storm_ndvi: number | null;
  immediate_drop: number | null;
  recovery_slope_per_year: number | null;
  survival_pct_low: number | null;
  survival_pct_high: number | null;
  data_origin: string;
}

export interface StacMetadata {
  data_origin: string;
  stac_collection: string;
  scene_id: string;
  acquisition_date: string;
  scene_cloud_cover_pct: number;
  gmw_citation: string;
}

export interface SourceRecord {
  source_name: string;
  area_hectares: number;
  sapling_count: number;
  claimed_planting_date: string;
  notes: string;
}

export interface SourceReconciliation {
  sources: SourceRecord[];
  discrepancies: {
    area: boolean;
    sapling_count: boolean;
    planting_date: boolean;
  };
  has_any_discrepancy: boolean;
  recommended: {
    area_hectares: number;
    sapling_count: number;
    claimed_planting_date: string;
  };
  rationale: string[];
}

export interface ClaimWorkflowState {
  claim_code: string;
  community_photo_count: number;
  community_survival_notes: string | null;
  community_submitted_by: string | null;
  community_submitted_at: string | null;
  reconciliation_signed_off: number;
  reconciliation_signed_off_by: string | null;
  reconciliation_signed_off_at: string | null;
  reconciliation_signoff_note: string | null;
  last_inspection_by: string | null;
  last_inspection_at: string | null;
  last_inspection_notes: string | null;
  last_inspection_survival_pct: number | null;
}

export type UserRole = "community_user" | "verifier_buyer";

export type UploadCategory =
  | "field_photo"
  | "village_notebook"
  | "forest_dept_record"
  | "consultant_sheet"
  | "boundary_geojson";

export type UploadReviewStatus = "pending_review" | "verified" | "needs_clarification";

export interface ClaimUpload {
  id: number;
  claim_id: string;
  uploaded_by_user_id: number;
  uploaded_by_name: string;
  category: UploadCategory;
  filename: string;
  stored_path: string;
  mime_type: string;
  file_size_bytes: number;
  file_sha256: string;
  capture_date: string;
  gps_lat: number | null;
  gps_lon: number | null;
  notes: string;
  review_status: UploadReviewStatus;
  reviewer_note: string | null;
  created_at: string;
}

export interface CreateClaimPayload {
  site_name: string;
  community_name: string;
  organization_name: string;
  claimed_planting_date: string;
  area_hectares: number;
  sapling_count: number;
  community_notes: string;
  geometry_geojson?: Record<string, unknown> | null;
  center_lat?: number | null;
  center_lon?: number | null;
}

export interface AuthUser {
  id: number;
  username: string;
  display_name: string;
  organization: string;
  role: UserRole;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  user: AuthUser;
}

export interface WriteActionResponse {
  status: string;
  claim_id: string;
  ledger_block: {
    block_index: number;
    claim_id: string;
    timestamp: string;
    editor_role: string;
    action: string;
    block_hash: string;
    previous_hash: string;
  };
  claim_detail: ClaimDetail;
}

export interface SceneReference {
  scene_id: string;
  acquisition_date: string;
  cloud_cover_pct: number;
}

export interface VerifierDecision {
  id: number;
  claim_code: string;
  decision: "Verified" | "Flagged" | "More Evidence Required" | "Dispute Escalated";
  rationale: string;
  decided_by_name: string;
  created_at: string;
}

export interface EvidenceRequest {
  id: number;
  claim_code: string;
  requested_item: string;
  details: string;
  status: "open" | "submitted" | "resolved";
  requested_by_name: string;
  resolution_note?: string | null;
  created_at: string;
  updated_at?: string | null;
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
  source_reconciliation?: SourceReconciliation;
  disturbance_recovery?: DisturbanceRecovery;
  data_origin?: string;
  scene_ids?: SceneReference[];
  stac_metadata?: StacMetadata | null;
  verifier_decisions?: VerifierDecision[];
  evidence_requests?: EvidenceRequest[];
  workflow_state?: ClaimWorkflowState;
}

export interface LedgerBlock {
  block_index: number;
  claim_id: string;
  timestamp: string;
  editor_role: string;
  action: string;
  payload: Record<string, unknown>;
  previous_hash: string;
  block_hash: string;
  expected_hash: string;
  is_valid: boolean;
  is_tampered_origin: boolean;
}

export interface LedgerResponse {
  valid: boolean;
  chain_valid?: boolean;
  anchor_status?: "matched" | "mismatch" | "unanchored";
  anchored_hash?: string | null;
  total_blocks: number;
  broken_block_indices: number[];
  tampered_block_indices: number[];
  latest_block_hash: string;
  blocks: LedgerBlock[];
}

export interface ValidationDetector {
  name: string;
  cases_tested: number;
  detection_rate_pct: number;
  summary: string;
}

export interface MisclassifiedCase {
  test_id: string;
  expected: Verdict;
  predicted: Verdict;
  reason: string;
}

export interface ValidationResponse {
  total_cases: number;
  tamper_tests: number;
  metrics: {
    precision: number;
    precision_ci_95?: [number, number];
    recall: number;
    recall_ci_95?: [number, number];
    f1?: number;
    f1_ci_95?: [number, number];
    false_positive_rate: number;
    false_contradiction_rate?: number;
    overall_accuracy_pct: number;
    tamper_detection_rate_pct: number;
    overlap_detection_rate_pct: number;
  };
  verdict_labels: Verdict[];
  confusion_matrix: Record<Verdict, Record<Verdict, number>>;
  misclassified_cases?: MisclassifiedCase[];
  known_failure_modes?: string[];
  detectors: ValidationDetector[];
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
  pending_uploads_count?: number;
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
