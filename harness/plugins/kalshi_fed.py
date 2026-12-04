"""What the Kalshi prediction market prices for the next Federal Reserve decision.

Context only. It is shown on the desk page next to the forecast and never enters the model:
Kalshi's Fed markets start in 2021, too short a history to test.

Each Fed meeting has one market per rate level: "will the upper bound of the target range be
above X after the meeting?". The yes price of each is read as a probability. Differences
between neighbouring levels give the probability of each outcome.
"""
import json
from datetime import datetime, timezone

from .treasury_yields import _get

API = "https://api.elections.kalshi.com/trade-api/v2"
SERIES = "KXFED"
SOURCE = f"{API}/markets?series_ticker={SERIES}"


def _price(market):
    """Mid of the yes bid and ask when the spread is tight, else the last traded price."""
    def num(key):
        try:
            return float(market.get(key))
        except (TypeError, ValueError):
            return None
    bid, ask, last = num("yes_bid_dollars"), num("yes_ask_dollars"), num("last_price_dollars")
    if bid is not None and ask is not None and 0 <= ask - bid <= 0.20:
        return (bid + ask) / 2
    return last


def _strike(ticker):
    try:
        return float(ticker.rsplit("-T", 1)[1])
    except (IndexError, ValueError):
        return None


def summarise(markets, current_rate, now=None):
    """Turn one meeting's markets into outcome probabilities. Pure function, no network.

    markets: list of dicts with ticker, close_time and yes prices, all for the same meeting.
    current_rate: today's upper bound of the target range, in percent.
    """
    points = []
    for m in markets:
        strike, price = _strike(m.get("ticker", "")), _price(m)
        if strike is None or price is None:
            continue
        points.append((strike, min(max(price, 0.0), 1.0)))
    points.sort()
    if len(points) < 3:
        raise ValueError("fewer than three priced rate levels")
    strikes = [s for s, _ in points]
    above = []
    floor = 1.0
    for _, p in points:                      # P(rate > strike) cannot rise as the strike rises
        floor = min(floor, p)
        above.append(floor)
    step = 0.25
    outcomes = {round(strikes[0], 2): 1.0 - above[0]}
    for i, s in enumerate(strikes):
        nxt = above[i + 1] if i + 1 < len(above) else 0.0
        outcomes[round(s + step, 2)] = above[i] - nxt
    outcomes = {k: round(v, 3) for k, v in outcomes.items() if v >= 0.0075}   # drop bid/ask rounding dust
    expected = strikes[0] + step * sum(above)
    top = max(outcomes, key=outcomes.get)
    change = round(top - current_rate, 2)
    label = "no change" if abs(change) < 0.01 else (
        f"a {abs(change):.2f}-point {'increase' if change > 0 else 'cut'}")
    return {
        "meeting": str(markets[0].get("event_ticker", "")),
        "meeting_date": str(markets[0].get("close_time", ""))[:10],
        "current_rate": round(float(current_rate), 2),
        "expected_rate": round(expected, 3),
        "most_likely_rate": top,
        "most_likely_probability": outcomes[top],
        "most_likely_label": label,
        "outcomes": [{"rate": k, "probability": v} for k, v in sorted(outcomes.items())],
        "source": SOURCE,
    }


def fetch_context(current_rate, now=None):
    """Probabilities for the next meeting that has not closed yet."""
    now = now or datetime.now(timezone.utc)
    events = json.loads(_get(f"{API}/events?series_ticker={SERIES}&limit=200")).get("events", [])
    dated = sorted((m, e["event_ticker"]) for e in events
                   if e.get("event_ticker") and (m := _ticker_month(e["event_ticker"])) is not None)
    this_month = (now.year, now.month)
    for month, ticker in dated:              # earliest meeting month first; at most three tries
        if month < this_month:
            continue
        if month > _add_months(this_month, 4):
            break
        markets = json.loads(_get(f"{API}/markets?event_ticker={ticker}&limit=100")).get("markets", [])
        if not markets:
            continue
        try:
            close = datetime.fromisoformat(str(markets[0]["close_time"]).replace("Z", "+00:00"))
        except (KeyError, ValueError):
            continue
        if close > now:
            return summarise(markets, current_rate, now)
    raise ValueError("no open Fed decision market found")


MONTHS = {m: i + 1 for i, m in enumerate(
    ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"])}


def _ticker_month(ticker):
    """'KXFED-26DEC' -> (2026, 12). None when the ticker has another shape."""
    try:
        tail = ticker.split("-", 1)[1]
        return 2000 + int(tail[:2]), MONTHS[tail[2:5].upper()]
    except (IndexError, KeyError, ValueError):
        return None


def _add_months(ym, n):
    total = ym[0] * 12 + (ym[1] - 1) + n
    return total // 12, total % 12 + 1
