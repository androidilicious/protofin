"""Sources for the desk alert (expected size of the next 10-year yield move).

  MoveIndex   ICE BofA MOVE index, daily. Proprietary: fetched at run time, never stored.
  Vix         CBOE VIX and 3-month VIX from FRED. CBOE copyright: fetched, never stored.
  Cpi         Consumer price index from FRED (Bureau of Labor Statistics, public domain).
  FedTarget   Upper bound of the federal funds target range from FRED (Federal Reserve).

Restricted plugins hand their readings to the run in memory. The run uses them to compute
derived numbers (how unusual a reading is, its contribution to the forecast) and writes
only those derived numbers.
"""
import json

from ..contract import PUBLIC, RESTRICTED, Plugin, Reading
from .treasury_yields import FRED, _get, parse_fred

YAHOO = ("https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"
         "?period1=0&period2=4102444800&interval=1d")


def parse_yahoo_chart(text, series, source):
    """Yahoo chart JSON: parallel arrays of unix timestamps and daily closes."""
    from datetime import datetime, timezone
    data = json.loads(text)
    result = (data.get("chart") or {}).get("result") or []
    if not result:
        raise ValueError(f"Yahoo returned no chart for {series}")
    stamps = result[0].get("timestamp") or []
    closes = (((result[0].get("indicators") or {}).get("quote") or [{}])[0]).get("close") or []
    out = []
    for ts, value in zip(stamps, closes):
        if value is None:
            continue
        day = datetime.fromtimestamp(int(ts), tz=timezone.utc).date()
        out.append(Reading(series=series, date=str(day), value=float(value), source=source, unit="index"))
    if not out:
        raise ValueError(f"Yahoo chart for {series} had no closes")
    return out


class MoveIndex(Plugin):
    name = "move_index"
    title = "Bond market volatility (MOVE)"
    licence = RESTRICTED
    series = ("move",)

    def fetch(self, since=None):
        url = YAHOO.format(symbol="%5EMOVE")
        return parse_yahoo_chart(_get(url), "move", "Yahoo Finance chart API, symbol ^MOVE (ICE BofA MOVE index)")


class Vix(Plugin):
    name = "vix"
    title = "Stock market volatility (VIX, 1-month and 3-month)"
    licence = RESTRICTED
    series = ("vix", "vix3m")
    FRED_IDS = {"vix": "VIXCLS", "vix3m": "VXVCLS"}

    def fetch(self, since=None):
        out = []
        for series, fred_id in self.FRED_IDS.items():
            url = FRED.format(id=fred_id)
            out.extend(parse_fred(_get(url), series, url))
        return [Reading(r.series, r.date, r.value, r.source, "index") for r in out]


class Cpi(Plugin):
    name = "cpi"
    title = "Consumer prices (CPI)"
    licence = PUBLIC
    series = ("cpi",)

    def fetch(self, since=None):
        url = FRED.format(id="CPIAUCSL")
        return [Reading(r.series, r.date, r.value, r.source, "index 1982-84=100")
                for r in parse_fred(_get(url), "cpi", url)]


class FedTarget(Plugin):
    name = "fed_target"
    title = "Federal funds target, upper bound"
    licence = PUBLIC
    series = ("fed_target",)

    def fetch(self, since=None):
        url = FRED.format(id="DFEDTARU")
        return parse_fred(_get(url), "fed_target", url)


def desk_plugins():
    """Plugins the desk run needs on top of the ones in harness.plugins.all_plugins()."""
    return [MoveIndex(), Vix(), Cpi(), FedTarget()]
