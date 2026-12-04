"""The desk run: collect, replay, forecast, explain, check, record.

    python -m harness.desk               fetch the desk sources, write a new record and the site data
    python -m harness.desk --dry-run     do everything in a temporary folder and write nothing
    python -m harness.desk --no-fetch    use the store only (restricted sources will be missing)
    python -m harness.desk --refresh-base  also refresh the base harness sources first

What it writes under site/data/desk/:
    latest.json            the newest record
    records/<id>.json      every record, chained by hash (see harness/record.py)
    records/index.json     one line per record
    replay.json            the walk-forward replay behind the admission of each signal
and data/registry/signals.json, the admit / watch / reject decision for each candidate.

Language models are optional and never produce numbers (see harness/brief.py).
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
from datetime import datetime, timezone

import pandas as pd

from . import brief, features, forecast, record, replay, store
from . import analyst, evaluate
from .contract import RESTRICTED

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG = os.path.join(BASE_DIR, "config", "desk.json")
OUT_DIR = os.path.join(BASE_DIR, "site", "data", "desk")
REGISTRY = os.path.join(BASE_DIR, "data", "registry", "signals.json")

# Where each raw series comes from, for the record. `stored` False means the licence does
# not allow republishing: the values are used in memory and never written.
SERIES_INFO = {
    "us10y": {"title": "10-year Treasury yield", "source": "US Treasury daily par yield curve (FRED H.15 as fallback)", "stored": True},
    "us2y": {"title": "2-year Treasury yield", "source": "US Treasury daily par yield curve (FRED H.15 as fallback)", "stored": True},
    "cpi": {"title": "Consumer price index", "source": "Bureau of Labor Statistics via FRED, series CPIAUCSL", "stored": True},
    "fed_target": {"title": "Fed funds target, upper bound", "source": "Federal Reserve via FRED, series DFEDTARU", "stored": True},
    "fomc_tone": {"title": "Fed statement tone", "source": "federalreserve.gov statements scored with FOMC-RoBERTa", "stored": True},
    "epu": {"title": "Economic policy uncertainty", "source": "Baker, Bloom and Davis, policyuncertainty.com", "stored": True},
    "gpr": {"title": "Geopolitical risk", "source": "Caldara and Iacoviello, matteoiacoviello.com/gpr.htm", "stored": True},
    "move": {"title": "MOVE bond volatility index", "source": "ICE BofA MOVE index via Yahoo Finance", "stored": False},
    "vix": {"title": "VIX, 1-month", "source": "CBOE via FRED, series VIXCLS", "stored": False},
    "vix3m": {"title": "VIX, 3-month", "source": "CBOE via FRED, series VXVCLS", "stored": False},
}
STORE_SERIES = [k for k, v in SERIES_INFO.items() if v["stored"]]
RESTRICTED_FEATURES = {"move_level": ["move"], "vix_term": ["vix", "vix3m"]}


def load_config(path=CONFIG):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def git_commit():
    try:
        out = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=BASE_DIR, capture_output=True,
                             text=True, timeout=10)
        return out.stdout.strip() or "unknown"
    except Exception:  # noqa: BLE001
        return "unknown"


def collect(plugins, store_dir, fetched_at):
    """Fetch each plugin. Public readings go to the store. Restricted ones are returned in memory."""
    report, memory = [], {}
    for plugin in plugins:
        row = {"plugin": plugin.name, "title": plugin.title, "licence": plugin.licence, "series": list(plugin.series)}
        try:
            readings = plugin.fetch()
            row["readings"] = len(readings)
            if plugin.licence == RESTRICTED:
                for name in plugin.series:
                    s = pd.Series({r.date: r.value for r in readings if r.series == name}, dtype=float)
                    s.index = pd.to_datetime(s.index)
                    memory[name] = s.sort_index()
                row["status"] = "fetched, not stored (restricted licence)"
            else:
                row["added"] = store.append(readings, plugin.name, store_dir=store_dir, fetched_at=fetched_at)
                row["status"] = "ok"
        except Exception as exc:  # noqa: BLE001  one broken source must not stop the run
            row["status"] = f"failed: {type(exc).__name__}: {exc}"
        report.append(row)
    return report, memory


def changes_since(forecasts, previous):
    """What moved since the last record for an earlier date. None when there is no such record."""
    if not previous:
        return None
    out = {"previous_id": previous.get("id"), "previous_as_of": previous.get("as_of"), "horizons": {}}
    for hz, fc in forecasts.items():
        before = (previous.get("forecasts") or {}).get(hz) or {}
        if fc.get("status") != "ok" or before.get("status") != "ok":
            continue
        old = {c["id"]: c for c in before.get("contributions", [])}
        rows = []
        for c in fc.get("contributions", []):
            b = old.get(c["id"])
            rows.append({"id": c["id"], "label": c.get("label", c["id"]),
                         "contribution_change_bp": None if b is None else round(c["contribution_bp"] - b["contribution_bp"], 1),
                         "unusual_change": None if b is None else round(c["unusual"] - b["unusual"], 2)})
        out["horizons"][hz] = {
            "forecast_before_bp": before["forecast_bp"],
            "forecast_change_bp": round(fc["forecast_bp"] - before["forecast_bp"], 1),
            "flag_before": before.get("flag"), "flag_now": fc.get("flag"),
            "flag_changed": before.get("flag") != fc.get("flag"),
            "by_signal": rows,
        }
    return out if out["horizons"] else None


def monitor_of(feats, replay_out, config):
    """Where every candidate signal stands today, for the Signals view.

    History is included only for signals built from data we may republish. For signals built
    from restricted sources only today's standing is written."""
    since = feats[feats.index >= pd.Timestamp(config["start"])]
    latest = feats.iloc[-1]
    rows = []
    for name in config["candidates"]:
        meta = features.FEATURES.get(name, {})
        col = since[name].dropna() if name in since else pd.Series(dtype=float)
        restricted = name in RESTRICTED_FEATURES
        status = {hz: next((c["status"] for c in r["candidates"] if c["id"] == name), "unavailable")
                  for hz, r in replay_out["horizons"].items()}
        row = {"id": name, "label": meta.get("label", name), "plain": meta.get("plain", ""),
               "needs": meta.get("needs", []), "restricted": restricted, "status": status,
               "unusual": None, "percentile": None, "unusual_month_ago": None, "value": None,
               "last_date": None, "history": None}
        now = latest.get(name)
        if len(col) > 60 and now == now:
            mean, std = float(col.mean()), float(col.std())
            std = std if std > 1e-12 else 1.0
            row["unusual"] = round((float(now) - mean) / std, 2)
            row["percentile"] = int(round(100.0 * float((col < now).mean())))
            row["last_date"] = str(col.index[-1].date())
            if len(col) > 22:
                row["unusual_month_ago"] = round((float(col.iloc[-22]) - mean) / std, 2)
            if not restricted:
                row["value"] = round(float(now), 4)
                monthly = col.groupby(col.index.to_period("M")).tail(1)
                row["history"] = {"dates": [str(d.date()) for d in monthly.index],
                                  "unusual": [round((float(v) - mean) / std, 2) for v in monthly]}
        rows.append(row)
    return {"generated_at": replay_out["generated_at"], "as_of": replay_out["as_of"], "signals": rows,
            "note": "How unusual is measured against each signal's own history since " + config["start"] + "."}


def market_of(feats, series, config):
    """Daily Treasury yields since the start date. Public data, shown for context."""
    since = feats[feats.index >= pd.Timestamp(config["start"])]
    y2 = pd.Series(series.get("us2y"), dtype=float)
    if len(y2):
        y2.index = pd.to_datetime(y2.index)
    y2 = y2.reindex(since.index)
    return {"dates": [str(d.date()) for d in since.index],
            "us10y": [round(float(v), 3) for v in since["us10y"]],
            "us2y": [None if v != v else round(float(v), 3) for v in y2]}


def build(series, config, now, commit="unknown", context=None, sources_report=None, llm=None, previous=None):
    """Everything after data collection. Pure: no network, no files. Returns (record_body, replay_out)."""
    feats = features.build(series)
    latest = feats.iloc[-1]
    as_of = latest.name
    replay_out = {"generated_at": now, "as_of": str(as_of.date()), "config": {
        k: config[k] for k in ("model_version", "start", "ridge_penalty", "primary_horizon", "admission", "alert")},
        "feature_meta": features.FEATURES, "horizons": {}}
    forecasts, summary = {}, {}
    for hz in config["horizons"]:
        table = features.sample(feats, hz)
        result = replay.run(table, config["candidates"], config, hz)
        replay_out["horizons"][hz] = result
        fc = forecast.make(table, latest, result["admitted"], config, hz)
        for c in fc.get("contributions", []):
            meta = features.FEATURES.get(c["id"], {})
            c["label"], c["plain"] = meta.get("label", c["id"]), meta.get("plain", "")
            if c["id"] in RESTRICTED_FEATURES:        # never write raw restricted values or their moments
                c.pop("history_mean", None), c.pop("history_std", None)
                c["value"], c["value_note"] = None, "raw value not stored (source licence)"
            else:
                c["value"] = round(float(latest[c["id"]]), 4)
                c["history_mean"], c["history_std"] = round(c["history_mean"], 4), round(c["history_std"], 4)
        forecasts[hz] = fc
        m = result.get("model") or {}
        summary[hz] = {"n": m.get("n"), "r2": m.get("r2"), "p": m.get("p"), "r2_rising": m.get("r2_rising"),
                       "r2_falling": m.get("r2_falling"), "admitted": result["admitted"],
                       "random_sets": m.get("random_sets")}

    fresh = features.freshness({k: series.get(k) for k in SERIES_INFO}, as_of)
    inputs = {}
    for name, info in SERIES_INFO.items():
        row = {**info, **fresh[name], "licence": "restricted" if not info["stored"] else "public or attribution"}
        s = series.get(name)
        if info["stored"] and s is not None and len(s) and fresh[name]["status"] != "missing":
            row["latest_value"] = round(float(pd.Series(s).dropna().iloc[-1]), 4)
        else:
            row["latest_value"] = None
        inputs[name] = row

    change = latest.get("regime_change")
    change = None if change != change else round(float(change), 2)
    primary = config["primary_horizon"]
    stamp = datetime.fromisoformat(now).strftime("%Y%m%dT%H%M%SZ")
    body = {
        "id": stamp, "schema": 2, "generated_at": now, "as_of": str(as_of.date()),
        "primary_horizon": primary,
        "target": {"series": "us10y", "title": "10-year Treasury yield",
                   "latest_percent": round(float(latest["us10y"]), 3)},
        "forecasts": forecasts,
        "regime": {"label": features.regime_label(change), "change_pp": change,
                   "definition": "change in the 2-year Treasury yield over about six months (126 trading days)"},
        "replay_summary": summary,
        "inputs": inputs,
        "context": context or {},
        "sources": sources_report or [],
        "model": {"version": config["model_version"], "commit": commit, "kind": "ridge regression on standardized signals",
                  "ridge_penalty": config["ridge_penalty"], "settings_owned_by_desk": config["desk_owned_settings"]},
    }
    if previous and previous.get("as_of") == body["as_of"]:
        previous = None                 # a re-run for the same date is not a change in the data
    body["changes"] = changes_since(forecasts, previous)
    body["brief"] = brief.write(body, features.FEATURES, llm=llm)
    replay_out["monitor"] = monitor_of(feats, replay_out, config)
    replay_out["market"] = market_of(feats, series, config)
    return body, replay_out


def previous_record(records_dir, series):
    """The newest record whose data date is before today's data date, or None."""
    y10 = series.get("us10y")
    if y10 is None or len(y10) == 0:
        return None
    today = str(pd.to_datetime(pd.Series(y10).index[-1]).date())
    for row in reversed(record.read_index(records_dir)):
        if row.get("as_of") and row["as_of"] < today:
            try:
                with open(os.path.join(records_dir, row["file"]), encoding="utf-8") as fh:
                    return json.load(fh)
            except (OSError, ValueError):
                return None
    return None


def registry_of(replay_out, now):
    rows = []
    for hz, result in replay_out["horizons"].items():
        for c in result["candidates"]:
            meta = features.FEATURES.get(c["id"], {})
            rows.append({"horizon": hz, "label": meta.get("label", c["id"]), "tested_on": now[:10],
                         "first_date": result["first_date"], "last_date": result["last_date"], **c})
    return {"generated_at": now, "rule": replay_out["config"]["admission"],
            "rule_text": "admit: beats the average guess and q at most q_max. watch: beats it with p at most "
                         "p_watch but fails the corrected test. reject: everything else.",
            "signals": rows}


def run(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true", help="write nothing outside a temporary folder")
    ap.add_argument("--no-fetch", action="store_true", help="use the store only")
    ap.add_argument("--refresh-base", action="store_true", help="also fetch the base harness plugins")
    ap.add_argument("--strict", action="store_true", help="exit 1 if a source fails or no forecast is made")
    ap.add_argument("--no-eval", action="store_true", help="skip the evaluation run")
    args = ap.parse_args(argv)

    if BASE_DIR not in sys.path:
        sys.path.insert(0, BASE_DIR)
    config = load_config()
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    tmp = tempfile.TemporaryDirectory() if args.dry_run else None
    out_dir = os.path.join(tmp.name, "desk") if tmp else OUT_DIR
    store_dir = store.STORE_DIR
    if tmp:                                   # a dry run reads the real store but appends to a copy
        import shutil
        store_dir = os.path.join(tmp.name, "store")
        shutil.copytree(store.STORE_DIR, store_dir) if os.path.isdir(store.STORE_DIR) else os.makedirs(store_dir)

    report, memory = [], {}
    if not args.no_fetch:
        from .plugins import all_plugins
        from .plugins.desk_sources import desk_plugins
        plugins = (all_plugins() if args.refresh_base else []) + desk_plugins()
        report, memory = collect(plugins, store_dir, now)
        for row in report:
            print(f"{row['plugin']:<16} {row['status']}  {row.get('added', '')}")

    series = {name: store.series(name, store_dir=store_dir) for name in STORE_SERIES}
    series.update(memory)
    if series["us10y"].empty:
        print("no 10-year yield history in the store: run `python -m harness.run` first")
        return 1

    context = {}
    if not args.no_fetch and not series["fed_target"].empty:
        try:
            from .plugins import kalshi_fed
            context["fed_odds"] = kalshi_fed.fetch_context(float(series["fed_target"].iloc[-1]))
            print("kalshi_fed       ok")
        except Exception as exc:  # noqa: BLE001
            report.append({"plugin": "kalshi_fed", "title": "Kalshi Fed decision market", "licence": "context only",
                           "series": [], "status": f"failed: {type(exc).__name__}: {exc}"})
            print(f"kalshi_fed       failed: {type(exc).__name__}: {exc}")

    records_dir = os.path.join(out_dir, "records")
    real_records = os.path.join(OUT_DIR, "records")       # a dry run still compares with the real last record
    body, replay_out = build(series, config, now, commit=git_commit(), context=context,
                             sources_report=report, llm=brief.default_llm(),
                             previous=previous_record(real_records, series))
    sealed = record.seal(body, records_dir)
    record.write(sealed, records_dir)
    monitor, market = replay_out.pop("monitor"), replay_out.pop("market")
    for name, payload in (("latest.json", sealed), ("replay.json", replay_out),
                          ("monitor.json", monitor), ("market.json", market)):
        with open(os.path.join(out_dir, name), "w", encoding="utf-8") as fh:
            json.dump(payload, fh, indent=1, ensure_ascii=False)
    llm = brief.default_llm()
    with open(os.path.join(out_dir, "qa.json"), "w", encoding="utf-8") as fh:
        json.dump(analyst.qa_file(sealed, llm), fh, indent=1, ensure_ascii=False)
    evaluation = None
    if not args.no_eval:
        try:
            if tmp and os.path.exists(os.path.join(OUT_DIR, evaluate.FILE)):   # a dry run reuses past results
                import shutil
                shutil.copy(os.path.join(OUT_DIR, evaluate.FILE), os.path.join(out_dir, evaluate.FILE))
            evaluation = evaluate.run(series, config, sealed, out_dir, build, now, llm=llm)
        except Exception as exc:  # noqa: BLE001  the evaluation must never stop the record
            print(f"evaluation failed: {type(exc).__name__}: {exc}")
    registry_path = os.path.join(tmp.name, "signals.json") if tmp else REGISTRY
    os.makedirs(os.path.dirname(registry_path), exist_ok=True)
    with open(registry_path, "w", encoding="utf-8") as fh:
        json.dump(registry_of(replay_out, now), fh, indent=1)
    ok, problems = record.verify_chain(records_dir)

    primary = sealed["forecasts"][sealed["primary_horizon"]]
    print()
    print(sealed["brief"]["text"])
    print()
    print(f"brief written by: {sealed['brief']['author']}; record {sealed['id']} "
          f"(#{sealed['chain']['sequence']}); chain {'ok' if ok else 'BROKEN: ' + '; '.join(problems)}")
    if evaluation:
        print(evaluate.summary(evaluation))
    if not args.dry_run:
        print(f"wrote {os.path.relpath(out_dir, BASE_DIR)}")
    if tmp:
        tmp.cleanup()
    failed = [r for r in report if str(r["status"]).startswith("failed")]
    if not ok:
        return 1
    if evaluation and evaluation["checker"]["caught"] != evaluation["checker"]["cases"]:
        print("the checker let a known-bad brief through: " + "; ".join(evaluation["checker"]["missed"]))
        return 1
    if args.strict and (failed or primary.get("status") != "ok"):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(run())
