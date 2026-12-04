"""Today's forecast of the size of the next 10-year yield move, with each signal's share.

The model is the same ridge regression the replay scores, fitted on every past decision
date whose outcome is known. The forecast is an expected size in basis points. It says
nothing about direction.

  forecast = average past move + sum over signals of (weight x how unusual the signal is)

"How unusual" is the signal's distance from its own average over the fitting history, in
standard deviations. Each term of the sum is that signal's contribution, in basis points.
"""
import numpy as np

from . import replay

FLAGS = ("HOLD", "REVIEW", "ESCALATE")


def _percentile_rank(history, value):
    history = np.asarray([h for h in history if h == h], float)
    if len(history) == 0:
        return None
    return float(100.0 * np.mean(history < value))


def make(table, latest, signals, config, horizon):
    """Forecast for the decision date `latest.name` (the newest feature row).

    table    features.sample() output for this horizon
    latest   the newest daily feature row (a pandas Series)
    signals  ids of the admitted signals
    """
    hz = config["horizons"][horizon]
    alpha, warmup, lag = float(config["ridge_penalty"]), int(hz["warmup"]), int(hz.get("lag", 1))
    import pandas as pd
    table = table[table.index >= pd.Timestamp(config["start"])]
    wanted = list(signals)
    used = [s for s in wanted if s in latest.index and latest[s] == latest[s]]
    dropped = [s for s in wanted if s not in used]
    train = table.dropna(subset=used + ["target"]) if used else table.dropna(subset=["target"])
    train = train[train.index < latest.name]
    y = train["target"].to_numpy(float)
    if len(y) < warmup:
        return {"status": "not enough history", "horizon": horizon, "signals_used": used,
                "signals_dropped": dropped}
    baseline = float(y.mean())
    out = {"status": "ok", "horizon": horizon, "label": hz["label"], "as_of": str(latest.name.date()),
           "signals_wanted": wanted, "signals_used": used, "signals_dropped": dropped,
           "degraded": bool(dropped), "training_periods": int(len(y)),
           "training_first": str(train.index[0].date()), "training_last": str(train.index[-1].date()),
           "baseline_bp": round(baseline * 100, 1), "ridge_penalty": alpha,
           "material_move_bp": hz["material_bp"]}
    if not used:
        out.update(forecast_bp=out["baseline_bp"], contributions=[], percentile=None,
                   flag="HOLD", borderline=False, review_cut_bp=None, escalate_cut_bp=None,
                   range=None, after_same_flag=None,
                   note="No admitted signal is available today, so the forecast is the plain average.")
        return out

    X = train[used].to_numpy(float)
    model = replay._fit(X, y, alpha)
    x = latest[used].to_numpy(float)
    z = (x - model["mean"]) / model["std"]
    parts = model["weights"] * z
    forecast = baseline + float(parts.sum())
    contributions = []
    for col, (name, zi, wi, pi, mean, std) in enumerate(zip(used, z, model["weights"], parts, model["mean"], model["std"])):
        contributions.append({
            "id": name, "unusual": round(float(zi), 2),
            "percentile": int(round(100.0 * float(np.mean(X[:, col] < x[col])))),
            "weight_bp_per_unit": round(float(wi) * 100, 2),
            "contribution_bp": round(float(pi) * 100, 1),
            "history_mean": float(mean), "history_std": float(std),
        })
    # Rounded parts must add up to the rounded forecast: put any rounding remainder on the baseline line.
    forecast_bp = round(forecast * 100, 1)
    out["baseline_bp"] = round(forecast_bp - sum(c["contribution_bp"] for c in contributions), 1)

    past_all, _ = replay.walk_forward(X, y, warmup, alpha, lag)
    past = past_all[~np.isnan(past_all)]
    pct = _percentile_rank(past, forecast)
    review_pct, escalate_pct = config["alert"]["review_percentile"], config["alert"]["escalate_percentile"]
    review_cut = float(np.percentile(past, review_pct)) if len(past) else None
    escalate_cut = float(np.percentile(past, escalate_pct)) if len(past) else None
    flag = "HOLD"
    if review_cut is not None and forecast >= review_cut:
        flag = "REVIEW"
    if escalate_cut is not None and forecast >= escalate_cut:
        flag = "ESCALATE"
    margin = config["alert"]["borderline_bp"] / 100.0
    borderline = any(c is not None and abs(forecast - c) <= margin for c in (review_cut, escalate_cut))
    out.update(
        forecast_bp=forecast_bp, contributions=contributions,
        percentile=None if pct is None else round(pct),
        flag=flag, borderline=bool(borderline),
        review_cut_bp=None if review_cut is None else round(review_cut * 100, 1),
        escalate_cut_bp=None if escalate_cut is None else round(escalate_cut * 100, 1),
        past_forecasts=int(len(past)),
    )

    # How far off has a forecast like this been? Scale today's forecast by past actual / forecast.
    rq = replay.ratio_quantiles(y, past_all)
    out["range"] = None if rq is None else {
        "periods": rq["periods"],
        **{f"p{q}_bp": round(forecast * rq[f"p{q}"] * 100, 1) for q in replay.RATIO_QUANTILES}}
    # What followed the same flag in the past.
    flags = replay.flag_path(past_all, review_pct, escalate_pct)
    same = [r for r in replay.outcomes_by_flag(y, flags, hz["material_bp"] / 100.0) if r["flag"] == flag]
    out["after_same_flag"] = same[0] if same and same[0]["periods"] else None
    return out
