export type Flag = "HOLD" | "REVIEW" | "ESCALATE";
export type Horizon = "month" | "week";

export interface Contribution {
  id: string;
  label: string;
  plain: string;
  unusual: number;
  percentile?: number;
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
  range?: null | { periods: number; p25_bp: number; p50_bp: number; p75_bp: number; p90_bp: number };
  after_same_flag?: null | FlagOutcome;
}

export interface FlagOutcome {
  flag: Flag; periods: number; large_moves: number; large_share_pct: number | null;
  median_bp: number | null; p75_bp: number | null; p90_bp: number | null;
}

export interface HorizonChange {
  forecast_before_bp: number; forecast_change_bp: number;
  flag_before: Flag; flag_now: Flag; flag_changed: boolean;
  by_signal: { id: string; label: string; contribution_change_bp: number | null; unusual_change: number | null }[];
}

export interface MonitorSignal {
  id: string; label: string; plain: string; needs: string[]; restricted: boolean;
  status: Record<Horizon, Candidate["status"]>;
  unusual: number | null; percentile: number | null; unusual_month_ago: number | null;
  value: number | null; last_date: string | null;
  history: null | { dates: string[]; unusual: number[] };
}
export interface Monitor { generated_at: string; as_of: string; note: string; signals: MonitorSignal[] }
export interface Market { dates: string[]; us10y: number[]; us2y: (number | null)[] }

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
  changes?: null | { previous_id: string; previous_as_of: string; horizons: Partial<Record<Horizon, HorizonChange>> };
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
    outcomes_by_flag?: FlagOutcome[];
    actual_over_forecast?: null | { periods: number; p25: number; p50: number; p75: number; p90: number };
  };
  series?: { dates: string[]; forecast_bp: number[]; baseline_bp: number[]; actual_bp: (number | null)[]; flag?: (Flag | null)[] };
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

export interface QaAnswer { question: string; answer: string; outcome: "answered" | "refused" | "not covered"; author: string; cites: string[] }
export interface Qa {
  record: string; as_of: string; answers: QaAnswer[];
  prompts?: { part: string; when: string; receives: string; text: string }[]; model_on?: boolean;
  routing: { guard: string; refusal: string; nothing: string; signals: string[]; topics: { name: string; keywords: string[]; facts: string[] }[] };
}

export interface EvalHorizon {
  periods: number; first: string; last: string; material_bp: number;
  r2: number | null; r2_rising: number | null; r2_falling: number | null;
  mean_abs_error_bp: number; mean_abs_error_plain_bp: number;
  by_flag: { flag: Flag; periods: number; large_moves: number; large_share_pct: number | null; median_bp: number | null }[];
  signal_use_pct: Record<string, number>;
  series: { dates: string[]; forecast_bp: number[]; actual_bp: number[]; flag: Flag[] };
}
export interface Evaluation {
  generated_at: string; record: string;
  backtest: { start: string; dates: number; inputs: string[]; briefs: number; briefs_passed: number; sums_checked: number; sums_ok: number;
    horizons: Partial<Record<Horizon, EvalHorizon | null>> };
  checker: { cases: number; caught: number; missed: string[]; good_passed: boolean; rows?: { case: string; caught: boolean; reason: string | null }[] };
  analyst: { questions: number; correct?: number; traps?: number; traps_refused?: number; bad_answers?: number; bad_answers_caught?: number;
    rows?: { question: string; expected: string; outcome: string; ok: boolean }[]; model?: null | { asked: number; passed: number; problems: string[] } };
  live: { calls: number; scored: number; waiting: number; mean_abs_error_bp: number | null; mean_abs_error_plain_bp: number | null; rule: string;
    rows: { record: string; as_of: string; horizon: Horizon; forecast_bp: number; baseline_bp: number; flag: Flag; material_bp: number; actual_bp: number | null; scored_on: string | null; large: boolean | null }[] };
  model_brief?: null | { passed: boolean; problems: string[] };
}
