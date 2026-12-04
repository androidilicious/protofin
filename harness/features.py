"""Point-in-time features for the desk alert.

Every feature at day T is built only from values dated on or before T, and for data that
is published late, only from values already published by T. Nothing here fits a model.

Input: a dict of date-indexed pandas Series (daily unless noted):
  us10y, us2y            Treasury yields, percent
  move                   MOVE bond volatility index
  vix, vix3m             VIX, 1-month and 3-month
  cpi                    consumer price index, monthly, dated the first of the month
  fomc_tone, epu, gpr    the earlier harness signals, kept as candidates so the replay
                         can show with numbers whether they earn a place
A missing or empty series simply leaves its feature empty.
"""
import numpy as np
import pandas as pd

CPI_RELEASE_LAG_DAYS = 45        # a month's CPI is out by about the 15th of the next month
VOL_WINDOW = 21                  # trading days, about one month
REGIME_WINDOW = 126              # trading days, about six months
FILL_LIMIT = 5                   # carry a market reading across at most five missing days

FEATURES = {
    "move_level": {"label": "Bond market volatility (MOVE index)", "needs": ["move"],
                   "plain": "How large bond traders expect rate swings to be over the next month."},
    "vol_10y": {"label": "Recent swings in the 10-year yield", "needs": ["us10y"],
                "plain": "How much the 10-year yield moved day to day over the last month."},
    "vix_term": {"label": "VIX term structure (3-month over 1-month)", "needs": ["vix", "vix3m"],
                 "plain": "Stock market worry about the next three months compared with the next one. "
                          "A low reading means the worry is about the near term."},
    "cpi_yoy": {"label": "Consumer price inflation, year over year", "needs": ["cpi"],
                "plain": "How much consumer prices rose over twelve months, as last published."},
    "us2y_chg20": {"label": "2-year yield, 20-day change", "needs": ["us2y"],
                   "plain": "How far the 2-year yield moved over the last month."},
    "fomc_tone": {"label": "Fed statement tone", "needs": ["fomc_tone"],
                  "plain": "Hawkish minus dovish wording in the latest Fed statement."},
    "epu_mean30": {"label": "Economic policy uncertainty, 30-day mean", "needs": ["epu"],
                   "plain": "A news-based index of uncertainty about economic policy."},
    "gpr_mean30": {"label": "Geopolitical risk, 30-day mean", "needs": ["gpr"],
                   "plain": "A news-based index of geopolitical tension."},
}


def _clean(series):
    if series is None or len(series) == 0:
        return pd.Series(dtype=float)
    s = pd.Series(series).dropna().astype(float)
    s.index = pd.to_datetime(s.index)
    return s[~s.index.duplicated(keep="last")].sort_index()


def cpi_yoy_as_published(cpi, days):
    """Year-over-year CPI inflation on each trading day, using only months already released."""
    cpi = _clean(cpi)
    if cpi.empty:
        return pd.Series(np.nan, index=days)
    yoy = (cpi / cpi.shift(12) - 1.0) * 100.0
    yoy = yoy.dropna()
    released = yoy.copy()
    released.index = yoy.index + pd.Timedelta(days=CPI_RELEASE_LAG_DAYS)
    return released.reindex(days.union(released.index)).sort_index().ffill().reindex(days)


def build(series):
    """Daily feature table indexed by the 10-year yield's trading days."""
    y10 = _clean(series.get("us10y"))
    if y10.empty:
        raise ValueError("no 10-year yield history: the desk alert has nothing to forecast")
    days = y10.index
    y2 = _clean(series.get("us2y")).reindex(days).ffill(limit=FILL_LIMIT)
    out = pd.DataFrame(index=days)
    out["us10y"] = y10

    move = _clean(series.get("move"))
    out["move_level"] = move.reindex(days).ffill(limit=FILL_LIMIT) if not move.empty else np.nan
    out["vol_10y"] = y10.diff().rolling(VOL_WINDOW, min_periods=VOL_WINDOW - 5).std()

    vix, vix3m = _clean(series.get("vix")), _clean(series.get("vix3m"))
    if vix.empty or vix3m.empty:
        out["vix_term"] = np.nan
    else:
        ratio = (vix3m / vix).replace([np.inf, -np.inf], np.nan).dropna()
        out["vix_term"] = ratio.reindex(days).ffill(limit=FILL_LIMIT)

    out["cpi_yoy"] = cpi_yoy_as_published(series.get("cpi"), days)
    out["us2y_chg20"] = y2 - y2.shift(20)

    tone = _clean(series.get("fomc_tone"))
    out["fomc_tone"] = (tone.reindex(days.union(tone.index)).sort_index().ffill().reindex(days)
                        if not tone.empty else np.nan)
    for name in ("epu", "gpr"):
        raw = _clean(series.get(name))
        col = f"{name}_mean30"
        if raw.empty:
            out[col] = np.nan
        else:
            mean30 = raw.rolling(30, min_periods=20).mean()
            out[col] = mean30.reindex(days.union(mean30.index)).sort_index().ffill(limit=10).reindex(days)

    # Rate regime: has the 2-year yield gone up or down over about six months?
    out["regime_change"] = y2 - y2.shift(REGIME_WINDOW)
    return out


def regime_label(change):
    if change is None or change != change:
        return "unknown"
    return "rising" if change > 0 else "falling"


def sample(features, horizon):
    """Decision dates and the size of the move that followed, in percentage points.

    horizon "month": the last trading day of each month, move to the next month-end.
    horizon "week":  every fifth trading day, move over the next five trading days.
    The last row has no known outcome yet: its target is NaN.
    """
    y10 = features["us10y"]
    if horizon == "month":
        ym = features.index.to_period("M")
        picks = features.groupby(ym).tail(1)
        picks = picks[picks.index.to_period("M") < features.index[-1].to_period("M")]   # full months only
        nxt = picks["us10y"].shift(-1)
        target = (nxt - picks["us10y"]).abs()
    elif horizon == "week":
        picks = features.iloc[::5]
        future = y10.shift(-5).reindex(picks.index)
        target = (future - picks["us10y"]).abs()
    else:
        raise ValueError(f"unknown horizon: {horizon}")
    table = picks.copy()
    table["target"] = target
    return table


def freshness(series, as_of, daily_limit=7, monthly_limit=80):
    """Last date of each input and whether it is too old to trust on `as_of`."""
    as_of = pd.Timestamp(as_of)
    out = {}
    for name, raw in series.items():
        s = _clean(raw)
        if s.empty:
            out[name] = {"last_date": None, "age_days": None, "status": "missing"}
            continue
        last = s.index[s.index <= as_of]
        if len(last) == 0:
            out[name] = {"last_date": None, "age_days": None, "status": "missing"}
            continue
        age = int((as_of - last[-1]).days)
        sparse = name in ("cpi", "fomc_tone")
        limit = monthly_limit if sparse else daily_limit
        out[name] = {"last_date": str(last[-1].date()), "age_days": age,
                     "status": "ok" if age <= limit else "stale"}
    return out
