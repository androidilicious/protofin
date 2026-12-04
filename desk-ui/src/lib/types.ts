export type Flag = "HOLD" | "REVIEW" | "ESCALATE";
export type Horizon = "month" | "week";

export interface Contribution {
  id: string;
  label: string;
  plain: string;
  unusual: number;
  weight_bp_per_unit: number;
  contribution_bp: number;
  value: number | null;
  value_note?: string;
}

export interface Forecast {
  status: string;
  horizon: Horizon;
  label: string;
  as_of: string;
  signals_used: string[];
  signals_dropped: string[];
  degraded: boolean;
  training_periods: number;
  training_first: string;
  training_last: string;
  baseline_bp: number;
  forecast_bp: number;
  material_move_bp: number;
  contributions: Contribution[];
  percentile: number | null;
  flag: Flag;
  borderline: boolean;
  review_cut_bp: number | null;
  escalate_cut_bp: number | null;
  past_forecasts?: number;
  note?: string;
}

export interface Fact { id: string; label: string; text: string }
export interface ChallengeNote { level: "info" | "caution" | "warning" | "reviewer"; text: string; cite: string }

export interface InputRow {
  title: string;
  source: string;
  stored: boolean;
  last_date: string | null;
  age_days: number | null;
  status: "ok" | "stale" | "missing";
  licence: string;
  latest_value: number | null;
}

export interface FedOdds {
  meeting: string;
  meeting_date: string;
  current_rate: number;
  expected_rate: number;
  most_likely_rate: number;
  most_likely_probability: number;
  most_likely_label: string;
  outcomes: { rate: number; probability: number }[];
  source: string;
}

export interface ReplaySummary {
  n: number | null; r2: number | null; p: number | null;
  r2_rising: number | null; r2_falling: number | null; admitted: string[];
}

export interface DeskRecord {
  id: string;
  generated_at: string;
  as_of: string;
  primary_horizon: Horizon;
  target: { series: string; title: string; latest_percent: number };
  forecasts: Record<Horizon, Forecast>;
  regime: { label: "rising" | "falling" | "unknown"; change_pp: number | null; definition: string };
  replay_summary: Record<Horizon, ReplaySummary>;
  inputs: Record<string, InputRow>;
  context: { fed_odds?: FedOdds };
  sources: { plugin: string; title: string; status: string }[];
  model: { version: string; commit: string; kind: string; ridge_penalty: number; settings_owned_by_desk: string[] };
  brief: {
    facts: Fact[]; text: string; author: string;
    checks: { passed: boolean; problems: string[] };
    challenge: ChallengeNote[];
    model_attempt: null | { passed: boolean; problems: string[]; text: string };
  };
  chain: { sequence: number; previous_hash: string; hash: string };
}

export interface Candidate {
  id: string; n: number; r2: number | null; p: number | null; q: number | null;
  r2_rising: number | null; r2_falling: number | null;
  status: "admit" | "watch" | "reject" | "unavailable"; gain_if_added?: number | null;
}

export interface CutoffRow {
  percentile: number; periods: number; alerts: number; hits: number; false_alerts: number; events: number;
  events_caught_pct: number | null; rate_when_flagged_pct: number | null; rate_when_quiet_pct: number | null; base_rate_pct: number | null;
}

export interface ReplayHorizon {
  horizon: Horizon; label: string; first_date: string; last_date: string;
  periods: number; scored_periods: number; average_move_bp: number; material_move_bp: number;
  candidates: Candidate[]; admitted: string[];
  model: null | {
    n: number; r2: number | null; p: number | null; r2_rising: number | null; r2_falling: number | null;
    random_sets: { size: number; count: number; median_r2: number | null; share_beaten_pct: number | null };
    cutoffs: CutoffRow[];
  };
  series?: { dates: string[]; forecast_bp: number[]; baseline_bp: number[]; actual_bp: (number | null)[] };
}

export interface ReplayOut {
  generated_at: string; as_of: string;
  config: { model_version: string; start: string; ridge_penalty: number; primary_horizon: Horizon;
            admission: { q_max: number; p_watch: number };
            alert: { review_percentile: number; escalate_percentile: number } };
  feature_meta: Record<string, { label: string; plain: string }>;
  horizons: Record<Horizon, ReplayHorizon>;
}

export interface IndexRow {
  id: string; file: string; as_of: string; generated_at: string; flag: Flag | null;
  forecast_bp: number | null; baseline_bp: number | null; horizon: Horizon; degraded: boolean | null;
  sequence: number; hash: string;
}
