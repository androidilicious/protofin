import type { Flag } from "./types";

/** Percentile with linear interpolation, the same rule numpy uses. `sorted` must be ascending. */
export function percentileOfSorted(sorted: number[], pct: number) {
  if (sorted.length === 0) return NaN;
  const pos = ((sorted.length - 1) * pct) / 100;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function insertSorted(sorted: number[], v: number) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  sorted.splice(lo, 0, v);
}

export const MIN_HISTORY = 24;

/** The flag each past forecast would have raised. Each alert line uses only earlier forecasts. */
export function flagPath(forecast: number[], reviewPct: number, escalatePct: number): (Flag | null)[] {
  const sorted: number[] = [];
  return forecast.map((f, i) => {
    let flag: Flag | null = null;
    if (i >= MIN_HISTORY) {
      const review = percentileOfSorted(sorted, reviewPct);
      const escalate = percentileOfSorted(sorted, escalatePct);
      flag = f >= escalate ? "ESCALATE" : f >= review ? "REVIEW" : "HOLD";
    }
    insertSorted(sorted, f);
    return flag;
  });
}

export interface AlertStats {
  periods: number; events: number; alerts: number; hits: number; falseAlerts: number;
  caughtPct: number | null; rateFlaggedPct: number | null; rateQuietPct: number | null; baseRatePct: number | null;
}

/** What an alert above one line would have caught. A large move is `material` bp or more. */
export function alertStats(forecast: number[], actual: (number | null)[], pct: number, material: number): AlertStats {
  const sorted: number[] = [];
  let periods = 0, events = 0, alerts = 0, hits = 0, quietEvents = 0;
  forecast.forEach((f, i) => {
    const a = actual[i];
    if (i >= MIN_HISTORY && a !== null && a !== undefined) {
      const cut = percentileOfSorted(sorted, pct);
      const flagged = f >= cut;
      const event = a >= material;
      periods += 1;
      if (event) events += 1;
      if (flagged) alerts += 1;
      if (flagged && event) hits += 1;
      if (!flagged && event) quietEvents += 1;
    }
    insertSorted(sorted, f);
  });
  const quiet = periods - alerts;
  const r = (x: number) => Math.round(x * 10) / 10;
  return {
    periods, events, alerts, hits, falseAlerts: alerts - hits,
    caughtPct: events ? r((100 * hits) / events) : null,
    rateFlaggedPct: alerts ? r((100 * hits) / alerts) : null,
    rateQuietPct: quiet ? r((100 * quietEvents) / quiet) : null,
    baseRatePct: periods ? r((100 * events) / periods) : null,
  };
}

export const PERIODS_PER_YEAR = { month: 12, week: 252 / 5 } as const;
