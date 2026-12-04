"""Walk-forward replay: which signals would have helped forecast the size of the next move?

At each decision date the model is fitted only on earlier dates whose outcome was already
known, then asked to forecast the next move. The score is how much smaller its errors are
than a plain guess: "the next move will be average-sized" (the mean of past moves).

  r2   out-of-sample R squared against that baseline, in percent. 0 means no better.
  p    Clark-West test that the model truly beats the baseline (one-sided).
  q    the same p after Benjamini-Hochberg correction for testing several candidates.

Nothing here is tuned on the dates it is scored on: the ridge penalty and warm-up come
from config and are fixed before the replay runs.
"""
import itertools
import math

import numpy as np
import pandas as pd


def _fit(X, y, alpha):
    mu, sd = X.mean(0), X.std(0)
    sd = np.where(sd > 1e-12, sd, 1.0)
    Z = (X - mu) / sd
    yb = y.mean()
    w = np.linalg.solve(Z.T @ Z + alpha * np.eye(X.shape[1]), Z.T @ (y - yb))
    return {"mean": mu, "std": sd, "intercept": float(yb), "weights": w}


def _predict(model, x):
    return model["intercept"] + ((x - model["mean"]) / model["std"]) @ model["weights"]


def walk_forward(X, y, warmup, alpha, lag=1):
    """Forecast each row from rows at least `lag` steps earlier. Returns (forecast, baseline).

    `lag` is how many rows pass before a row's outcome is known (1 when samples do not overlap).
    Rows before `warmup` get NaN.
    """
    X = np.asarray(X, float).reshape(len(y), -1)
    y = np.asarray(y, float)
    n = len(y)
    forecast, baseline = np.full(n, np.nan), np.full(n, np.nan)
    for t in range(warmup, n):
        known = t - lag + 1
        if known < 2:
            continue
        baseline[t] = y[:known].mean()
        forecast[t] = baseline[t] if X.shape[1] == 0 else _predict(_fit(X[:known], y[:known], alpha), X[t])
    return forecast, baseline


def r2_percent(y, forecast, baseline):
    ok = ~(np.isnan(y) | np.isnan(forecast) | np.isnan(baseline))
    if ok.sum() < 5:
        return None
    den = float(np.sum((y[ok] - baseline[ok]) ** 2))
    if den <= 0:
        return None
    return 100.0 * (1.0 - float(np.sum((y[ok] - forecast[ok]) ** 2)) / den)


def clark_west(y, forecast, baseline):
    """One-sided p-value that `forecast` beats the nested `baseline` (Clark and West, 2007)."""
    ok = ~(np.isnan(y) | np.isnan(forecast) | np.isnan(baseline))
    if ok.sum() < 10:
        return None
    f = (y[ok] - baseline[ok]) ** 2 - ((y[ok] - forecast[ok]) ** 2 - (baseline[ok] - forecast[ok]) ** 2)
    sd = f.std(ddof=1)
    if sd <= 0:
        return None
    t = f.mean() / (sd / math.sqrt(len(f)))
    return 1.0 - 0.5 * (1.0 + math.erf(t / math.sqrt(2.0)))


def benjamini_hochberg(pvalues):
    """q-values for a list of p-values; None entries stay None."""
    idx = [i for i, p in enumerate(pvalues) if p is not None]
    out = [None] * len(pvalues)
    if not idx:
        return out
    order = sorted(idx, key=lambda i: pvalues[i])
    m = len(order)
    running = 1.0
    for rank in range(m, 0, -1):
        i = order[rank - 1]
        running = min(running, pvalues[i] * m / rank)
        out[i] = running
    return out


def _round(x, nd=2):
    return None if x is None or x != x else round(float(x), nd)


def _score(y, forecast, baseline, rising):
    scored = ~np.isnan(forecast)
    return {
        "n": int((scored & ~np.isnan(y)).sum()),
        "r2": _round(r2_percent(y, forecast, baseline)),
        "p": _round(clark_west(y, forecast, baseline), 4),
        "r2_rising": _round(r2_percent(np.where(rising, y, np.nan), forecast, baseline)),
        "r2_falling": _round(r2_percent(np.where(~rising, y, np.nan), forecast, baseline)),
    }


def decide(alone, q_max, p_watch):
    """Admission rule, fixed in config before the replay runs."""
    if alone["r2"] is None:
        return "unavailable"
    if alone["r2"] > 0 and alone.get("q") is not None and alone["q"] <= q_max:
        return "admit"
    if alone["r2"] > 0 and alone["p"] is not None and alone["p"] <= p_watch:
        return "watch"
    return "reject"


def cutoff_table(y, forecast, material, percentiles, min_history=24):
    """What an alert at each cutoff would have caught. The cutoff at each date is a
    percentile of forecasts made before that date, so no hindsight is used."""
    idx = np.where(~np.isnan(forecast) & ~np.isnan(y))[0]
    rows = []
    for pct in percentiles:
        flagged, events = [], []
        for pos, t in enumerate(idx):
            if pos < min_history:
                continue
            cut = np.percentile(forecast[idx[:pos]], pct)
            flagged.append(forecast[t] >= cut)
            events.append(y[t] >= material)
        flagged, events = np.array(flagged, bool), np.array(events, bool)
        n = len(flagged)
        if n == 0:
            continue
        alerts, hits = int(flagged.sum()), int((flagged & events).sum())
        quiet = n - alerts
        rows.append({
            "percentile": pct, "periods": n, "alerts": alerts, "hits": hits,
            "false_alerts": alerts - hits, "events": int(events.sum()),
            "events_caught_pct": _round(100.0 * hits / events.sum(), 1) if events.sum() else None,
            "rate_when_flagged_pct": _round(100.0 * hits / alerts, 1) if alerts else None,
            "rate_when_quiet_pct": _round(100.0 * (events & ~flagged).sum() / quiet, 1) if quiet else None,
            "base_rate_pct": _round(100.0 * events.mean(), 1),
        })
    return rows


def flag_path(forecast, review_pct, escalate_pct, min_history=24):
    """The flag each past forecast would have raised. The alert lines at each date are
    percentiles of the forecasts made before it, so no hindsight is used."""
    forecast = np.asarray(forecast, float)
    flags = [None] * len(forecast)
    idx = np.where(~np.isnan(forecast))[0]
    for pos, t in enumerate(idx):
        if pos < min_history:
            continue
        history = forecast[idx[:pos]]
        review, escalate = np.percentile(history, review_pct), np.percentile(history, escalate_pct)
        flags[t] = "ESCALATE" if forecast[t] >= escalate else "REVIEW" if forecast[t] >= review else "HOLD"
    return flags


RATIO_QUANTILES = (25, 50, 75, 90)


def ratio_quantiles(y, forecast):
    """How the actual move compared with the forecast in the past: quantiles of actual / forecast."""
    y, forecast = np.asarray(y, float), np.asarray(forecast, float)
    ok = ~(np.isnan(y) | np.isnan(forecast)) & (forecast > 0)
    if ok.sum() < 20:
        return None
    ratio = y[ok] / forecast[ok]
    return {"periods": int(ok.sum()), **{f"p{q}": float(np.percentile(ratio, q)) for q in RATIO_QUANTILES}}


def outcomes_by_flag(y, flags, material):
    """What followed each kind of flag in the past: typical and large moves, in basis points."""
    y = np.asarray(y, float)
    rows = []
    for flag in ("HOLD", "REVIEW", "ESCALATE"):
        pick = np.array([f == flag for f in flags]) & ~np.isnan(y)
        n = int(pick.sum())
        if n == 0:
            rows.append({"flag": flag, "periods": 0, "large_moves": 0, "large_share_pct": None,
                         "median_bp": None, "p75_bp": None, "p90_bp": None})
            continue
        v = y[pick]
        large = int((v >= material).sum())
        rows.append({"flag": flag, "periods": n, "large_moves": large,
                     "large_share_pct": _round(100.0 * large / n, 1),
                     "median_bp": _round(100 * float(np.median(v)), 1),
                     "p75_bp": _round(100 * float(np.percentile(v, 75)), 1),
                     "p90_bp": _round(100 * float(np.percentile(v, 90)), 1)})
    return rows


def run(table, candidates, config, horizon):
    """Replay one horizon. `table` comes from features.sample()."""
    hz = config["horizons"][horizon]
    alpha, warmup, lag = float(config["ridge_penalty"]), int(hz["warmup"]), int(hz.get("lag", 1))
    table = table[table.index >= pd.Timestamp(config["start"])]
    usable = [c for c in candidates if c in table.columns and table[c].notna().sum() > warmup + 24]
    missing = [c for c in candidates if c not in usable]
    core = table.dropna(subset=usable + ["target"]) if usable else table.dropna(subset=["target"])
    y = core["target"].to_numpy(float)
    rising = (core["regime_change"].to_numpy(float) > 0)
    _, base = walk_forward(np.empty((len(y), 0)), y, warmup, alpha, lag)

    rows, cache = [], {}

    def forecast_of(cols):
        key = tuple(sorted(cols))
        if key not in cache:
            cache[key] = walk_forward(core[list(key)].to_numpy(float), y, warmup, alpha, lag)[0]
        return cache[key]

    for c in usable:
        rows.append({"id": c, **_score(y, forecast_of([c]), base, rising)})
    qs = benjamini_hochberg([r["p"] for r in rows])
    for r, q in zip(rows, qs):
        r["q"] = _round(q, 4)
        r["status"] = decide(r, config["admission"]["q_max"], config["admission"]["p_watch"])
    for c in missing:
        rows.append({"id": c, "n": 0, "r2": None, "p": None, "q": None, "r2_rising": None,
                     "r2_falling": None, "status": "unavailable"})

    admitted = [r["id"] for r in rows if r["status"] == "admit"]
    result = {
        "horizon": horizon, "label": hz["label"],
        "first_date": str(core.index[0].date()) if len(core) else None,
        "last_date": str(core.index[-1].date()) if len(core) else None,
        "periods": int(len(core)), "scored_periods": int((~np.isnan(base)).sum()),
        "average_move_bp": _round(100.0 * float(np.nanmean(y)), 1) if len(y) else None,
        "material_move_bp": hz["material_bp"],
        "candidates": rows, "admitted": admitted,
    }
    if not admitted:
        result["model"] = None
        return result

    fc = forecast_of(admitted)
    model = _score(y, fc, base, rising)
    for r in rows:                                  # what each rejected or watched signal would add
        if r["status"] in ("watch", "reject") and r["id"] in usable:
            wider = _score(y, forecast_of(admitted + [r["id"]]), base, rising)
            r["gain_if_added"] = _round((wider["r2"] or 0) - (model["r2"] or 0))
    k = len(admitted)
    subsets = [s for s in itertools.combinations(usable, k)] if len(usable) >= k else []
    if len(subsets) > 300:
        rng = np.random.default_rng(0)
        subsets = [subsets[i] for i in rng.choice(len(subsets), 300, replace=False)]
    scores = [r2_percent(y, forecast_of(list(s)), base) for s in subsets]
    scores = [s for s in scores if s is not None]
    model["random_sets"] = {
        "size": k, "count": len(scores),
        "median_r2": _round(float(np.median(scores))) if scores else None,
        "share_beaten_pct": _round(100.0 * np.mean([model["r2"] >= s for s in scores]), 1) if scores else None,
    }
    model["cutoffs"] = cutoff_table(y, fc, hz["material_bp"] / 100.0, config["alert"]["table_percentiles"])
    flags = flag_path(fc, config["alert"]["review_percentile"], config["alert"]["escalate_percentile"])
    model["outcomes_by_flag"] = outcomes_by_flag(y, flags, hz["material_bp"] / 100.0)
    rq = ratio_quantiles(y, fc)
    model["actual_over_forecast"] = None if rq is None else {k: (_round(v, 3) if k != "periods" else v) for k, v in rq.items()}
    scored = ~np.isnan(fc)
    result["model"] = model
    result["series"] = {
        "dates": [str(d.date()) for d in core.index[scored]],
        "forecast_bp": [round(float(v) * 100, 1) for v in fc[scored]],
        "baseline_bp": [round(float(v) * 100, 1) for v in base[scored]],
        "actual_bp": [None if v != v else round(float(v) * 100, 1) for v in y[scored]],
        "flag": [flags[i] for i in np.where(scored)[0]],
    }
    return result
