"""Tests for the desk alert pipeline. No network: every source is synthetic or a fixture.

    python -m unittest discover -s tests -v
"""
import copy
import json
import os
import tempfile
import unittest

import numpy as np
import pandas as pd

from harness import brief, desk, features, forecast, record, replay
from harness.contract import PUBLIC, RESTRICTED, Plugin, Reading
from harness.plugins import desk_sources, kalshi_fed

CONFIG = desk.load_config()
NOW = "2026-06-30T22:30:00+00:00"


def synthetic(seed=7, end="2026-06-30"):
    """Twenty years of made-up daily data in which bond volatility clusters, and a 'move'
    series tracks that volatility. Everything else is noise, so only 'move' and the
    recent-swings feature should help forecast the size of the next move."""
    rng = np.random.default_rng(seed)
    days = pd.bdate_range("2006-01-02", end)
    n = len(days)
    log_vol = np.zeros(n)
    for t in range(1, n):
        log_vol[t] = 0.985 * log_vol[t - 1] + 0.12 * rng.standard_normal()
    vol = 0.05 * np.exp(log_vol - log_vol.mean())
    y10 = 4.0 + np.cumsum(vol * rng.standard_normal(n))
    y2 = 3.0 + np.cumsum(0.03 * rng.standard_normal(n))
    months = pd.date_range("2004-01-01", end, freq="MS")
    cpi = pd.Series(200 * np.cumprod(1 + 0.002 + 0.001 * rng.standard_normal(len(months))), index=months)
    tone_days = days[::30]
    return {
        "us10y": pd.Series(y10, index=days), "us2y": pd.Series(y2, index=days),
        "move": pd.Series(80 + 600 * vol + 3 * rng.standard_normal(n), index=days),
        "vix": pd.Series(18 + 2 * rng.standard_normal(n), index=days).clip(lower=9),
        "vix3m": pd.Series(20 + 2 * rng.standard_normal(n), index=days).clip(lower=10),
        "cpi": cpi,
        "fomc_tone": pd.Series(rng.uniform(-1, 1, len(tone_days)), index=tone_days),
        "epu": pd.Series(100 + 20 * rng.standard_normal(n), index=days),
        "gpr": pd.Series(100 + 20 * rng.standard_normal(n), index=days),
        "fed_target": pd.Series(4.0, index=days),
    }


class FeatureTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.series = synthetic()
        cls.feats = features.build(cls.series)

    def test_no_look_ahead(self):
        """Changing every value after day T must leave the features up to T untouched."""
        cut = pd.Timestamp("2020-06-30")
        changed = {}
        for name, s in self.series.items():
            s2 = s.copy()
            s2[s2.index > cut] = s2[s2.index > cut] * 3 + 11
            changed[name] = s2
        after = features.build(changed)
        cols = [c for c in self.feats.columns]
        a = self.feats.loc[:cut, cols]
        b = after.loc[:cut, cols]
        pd.testing.assert_frame_equal(a, b)

    def test_cpi_waits_for_its_release(self):
        """A month's inflation must not appear before that month's release lag has passed."""
        days = self.feats.index
        cpi = self.series["cpi"]
        yoy = (cpi / cpi.shift(12) - 1) * 100
        month = pd.Timestamp("2020-03-01")
        before = days[days < month + pd.Timedelta(days=features.CPI_RELEASE_LAG_DAYS)][-1]
        after = days[days >= month + pd.Timedelta(days=features.CPI_RELEASE_LAG_DAYS)][0]
        self.assertAlmostEqual(self.feats.loc[before, "cpi_yoy"], yoy[pd.Timestamp("2020-02-01")])
        self.assertAlmostEqual(self.feats.loc[after, "cpi_yoy"], yoy[month])

    def test_missing_source_leaves_an_empty_feature(self):
        partial = {k: v for k, v in self.series.items() if k not in ("move", "vix3m")}
        f = features.build(partial)
        self.assertTrue(f["move_level"].isna().all())
        self.assertTrue(f["vix_term"].isna().all())
        self.assertFalse(f["vol_10y"].dropna().empty)

    def test_sampling_targets_are_the_next_move(self):
        month = features.sample(self.feats, "month")
        d0, d1 = month.index[10], month.index[11]
        self.assertAlmostEqual(month["target"].iloc[10], abs(self.feats.loc[d1, "us10y"] - self.feats.loc[d0, "us10y"]))
        week = features.sample(self.feats, "week")
        i = self.feats.index.get_loc(week.index[20])
        self.assertAlmostEqual(week["target"].iloc[20],
                               abs(self.feats["us10y"].iloc[i + 5] - self.feats["us10y"].iloc[i]))
        self.assertTrue(np.isnan(week["target"].iloc[-1]) or week.index[-1] <= self.feats.index[-6])

    def test_no_yield_history_is_an_error(self):
        with self.assertRaises(ValueError):
            features.build({"us10y": pd.Series(dtype=float)})

    def test_freshness_marks_stale_and_missing(self):
        s = {"us10y": self.series["us10y"], "move": self.series["move"].loc[:"2026-05-01"], "vix": None}
        out = features.freshness(s, "2026-06-30")
        self.assertEqual(out["us10y"]["status"], "ok")
        self.assertEqual(out["move"]["status"], "stale")
        self.assertEqual(out["vix"]["status"], "missing")


class ReplayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.feats = features.build(synthetic())
        cls.month = features.sample(cls.feats, "month")
        cls.result = replay.run(cls.month, CONFIG["candidates"], CONFIG, "month")

    def test_walk_forward_never_uses_the_future(self):
        rng = np.random.default_rng(0)
        X, y = rng.standard_normal((120, 2)), rng.standard_normal(120)
        f1, b1 = replay.walk_forward(X, y, 60, 5.0)
        y2, X2 = y.copy(), X.copy()
        y2[90:] += 50
        X2[91:] -= 9
        f2, b2 = replay.walk_forward(X2, y2, 60, 5.0)
        np.testing.assert_allclose(f1[:91], f2[:91])
        np.testing.assert_allclose(b1[:91], b2[:91])
        self.assertTrue(np.isnan(f1[:60]).all())

    def test_informative_signal_is_admitted_and_noise_is_not(self):
        status = {c["id"]: c["status"] for c in self.result["candidates"]}
        self.assertEqual(status["move_level"], "admit")
        for noise in ("epu_mean30", "gpr_mean30", "fomc_tone"):
            self.assertNotEqual(status[noise], "admit", noise)
        self.assertIn("move_level", self.result["admitted"])
        self.assertGreater(self.result["model"]["r2"], 0)

    def test_missing_candidate_is_reported_not_dropped(self):
        table = self.month.copy()
        table["move_level"] = np.nan
        out = replay.run(table, CONFIG["candidates"], CONFIG, "month")
        row = [c for c in out["candidates"] if c["id"] == "move_level"][0]
        self.assertEqual(row["status"], "unavailable")

    def test_scores_against_known_values(self):
        y = np.array([1.0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
        base = np.full(12, 6.5)
        self.assertAlmostEqual(replay.r2_percent(y, y.copy(), base), 100.0)
        self.assertAlmostEqual(replay.r2_percent(y, base.copy(), base), 0.0)
        self.assertLess(replay.clark_west(y, y * 0.9 + 0.65, base), 0.01)

    def test_benjamini_hochberg(self):
        q = replay.benjamini_hochberg([0.01, 0.04, 0.03, None, 0.5])
        self.assertIsNone(q[3])
        self.assertAlmostEqual(q[0], 0.04)
        self.assertAlmostEqual(q[4], 0.5)
        self.assertTrue(all(a <= b + 1e-12 for a, b in zip(sorted(x for x in q if x is not None), [1] * 4)))

    def test_cutoff_table_counts_add_up(self):
        for row in self.result["model"]["cutoffs"]:
            self.assertEqual(row["hits"] + row["false_alerts"], row["alerts"])
            self.assertLessEqual(row["hits"], row["events"])
        pcts = [r["alerts"] for r in self.result["model"]["cutoffs"]]
        self.assertEqual(pcts, sorted(pcts, reverse=True))     # a higher cutoff flags fewer periods

    def test_flag_path_uses_only_earlier_forecasts(self):
        rng = np.random.default_rng(1)
        f = np.concatenate([np.full(5, np.nan), rng.uniform(5, 30, 80)])
        a = replay.flag_path(f, 67, 90)
        g = f.copy()
        g[60:] = 999.0
        b = replay.flag_path(g, 67, 90)
        self.assertEqual(a[:60], b[:60])
        self.assertTrue(all(x is None for x in a[:5 + 24]))
        self.assertEqual(set(x for x in a if x), {"HOLD", "REVIEW", "ESCALATE"})
        self.assertEqual(b[60], "ESCALATE")

    def test_outcomes_by_flag_counts(self):
        flags = self.result_flags()
        rows = self.result["model"]["outcomes_by_flag"]
        self.assertEqual([r["flag"] for r in rows], ["HOLD", "REVIEW", "ESCALATE"])
        self.assertEqual(sum(r["periods"] for r in rows), sum(1 for f, a in zip(flags, self.result["series"]["actual_bp"]) if f and a is not None))
        for r in rows:
            if r["periods"]:
                self.assertLessEqual(r["median_bp"], r["p75_bp"])
                self.assertLessEqual(r["p75_bp"], r["p90_bp"])
                self.assertLessEqual(r["large_moves"], r["periods"])
        # in data where volatility clusters, an escalate flag is followed by bigger moves than a hold
        self.assertGreater(rows[2]["median_bp"], rows[0]["median_bp"])

    def result_flags(self):
        return self.result["series"]["flag"]

    def test_ratio_quantiles(self):
        y = np.arange(1.0, 101.0)
        q = replay.ratio_quantiles(y, np.full(100, 2.0))
        self.assertEqual(q["periods"], 100)
        self.assertAlmostEqual(q["p50"], np.percentile(y / 2.0, 50))
        self.assertIsNone(replay.ratio_quantiles(y[:5], np.full(5, 2.0)))

    def test_admission_rule(self):
        self.assertEqual(replay.decide({"r2": 5.0, "p": 0.001, "q": 0.01}, 0.10, 0.10), "admit")
        self.assertEqual(replay.decide({"r2": 5.0, "p": 0.05, "q": 0.30}, 0.10, 0.10), "watch")
        self.assertEqual(replay.decide({"r2": -1.0, "p": 0.001, "q": 0.001}, 0.10, 0.10), "reject")
        self.assertEqual(replay.decide({"r2": None, "p": None, "q": None}, 0.10, 0.10), "unavailable")


class ForecastTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.feats = features.build(synthetic())
        cls.month = features.sample(cls.feats, "month")

    def test_parts_add_up_to_the_forecast(self):
        fc = forecast.make(self.month, self.feats.iloc[-1], ["move_level", "vol_10y"], CONFIG, "month")
        total = fc["baseline_bp"] + sum(c["contribution_bp"] for c in fc["contributions"])
        self.assertAlmostEqual(total, fc["forecast_bp"], places=6)
        self.assertIn(fc["flag"], forecast.FLAGS)

    def test_range_and_flag_history(self):
        fc = forecast.make(self.month, self.feats.iloc[-1], ["move_level", "vol_10y"], CONFIG, "month")
        r = fc["range"]
        self.assertLessEqual(r["p25_bp"], r["p50_bp"])
        self.assertLessEqual(r["p50_bp"], r["p75_bp"])
        self.assertLessEqual(r["p75_bp"], r["p90_bp"])
        self.assertGreater(r["periods"], 50)
        if fc["after_same_flag"]:
            self.assertEqual(fc["after_same_flag"]["flag"], fc["flag"])
        for c in fc["contributions"]:
            self.assertTrue(0 <= c["percentile"] <= 100)

    def test_missing_signal_degrades_instead_of_failing(self):
        latest = self.feats.iloc[-1].copy()
        latest["move_level"] = np.nan
        fc = forecast.make(self.month, latest, ["move_level", "vol_10y"], CONFIG, "month")
        self.assertTrue(fc["degraded"])
        self.assertEqual(fc["signals_dropped"], ["move_level"])
        self.assertEqual([c["id"] for c in fc["contributions"]], ["vol_10y"])

    def test_no_signal_falls_back_to_the_average(self):
        fc = forecast.make(self.month, self.feats.iloc[-1], [], CONFIG, "month")
        self.assertEqual(fc["forecast_bp"], fc["baseline_bp"])
        self.assertEqual(fc["flag"], "HOLD")

    def test_an_extreme_reading_escalates_and_a_calm_one_holds(self):
        hot, calm = self.feats.iloc[-1].copy(), self.feats.iloc[-1].copy()
        hot["move_level"] = self.feats["move_level"].max() * 1.5
        calm["move_level"] = self.feats["move_level"].min()
        self.assertEqual(forecast.make(self.month, hot, ["move_level"], CONFIG, "month")["flag"], "ESCALATE")
        self.assertEqual(forecast.make(self.month, calm, ["move_level"], CONFIG, "month")["flag"], "HOLD")

    def test_training_stops_before_the_decision_date(self):
        fc = forecast.make(self.month, self.feats.iloc[-1], ["move_level"], CONFIG, "month")
        self.assertLess(pd.Timestamp(fc["training_last"]), pd.Timestamp(fc["as_of"]))

    def test_short_history_is_reported(self):
        short = self.month.iloc[-20:]
        fc = forecast.make(short, self.feats.iloc[-1], ["move_level"], CONFIG, "month")
        self.assertEqual(fc["status"], "not enough history")


def make_record(llm=None, series=None):
    body, replay_out = desk.build(series or synthetic(), CONFIG, NOW, commit="abc1234",
                                  context={"fed_odds": kalshi_fed.summarise(KALSHI_FIXTURE, 4.0)}, llm=llm)
    return body, replay_out


KALSHI_FIXTURE = [
    {"ticker": f"KXFED-26DEC-T{s:.2f}", "event_ticker": "KXFED-26DEC", "close_time": "2026-12-09T18:55:00Z",
     "yes_bid_dollars": b, "yes_ask_dollars": a, "last_price_dollars": b}
    for s, b, a in [(3.50, "0.99", "1.00"), (3.75, "0.99", "1.00"), (4.00, "0.98", "0.99"),
                    (4.25, "0.04", "0.05"), (4.50, "0.00", "0.01")]
]


class BriefTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.body, _ = make_record()
        cls.facts = cls.body["brief"]["facts"]
        cls.text = cls.body["brief"]["text"]

    def test_template_brief_passes_its_checks(self):
        ok, problems = brief.verify(self.text, self.facts)
        self.assertTrue(ok, problems)
        self.assertEqual(self.body["brief"]["author"], "template")
        for label in brief.LABELS:
            self.assertIn(label, self.text)
        self.assertIn("Direction is not forecast", self.text)

    def test_an_altered_number_is_caught(self):
        fc = self.body["forecasts"]["month"]
        wrong = self.text.replace(f"{fc['forecast_bp']:.1f} bp expected", "99.9 bp expected")
        ok, problems = brief.verify(wrong, self.facts)
        self.assertFalse(ok)
        self.assertTrue(any("99.9" in p for p in problems))

    def test_a_made_up_citation_is_caught(self):
        ok, problems = brief.verify(self.text.replace("[forecast]", "[bloomberg]"), self.facts)
        self.assertFalse(ok)
        self.assertTrue(any("bloomberg" in p for p in problems))

    def test_direction_and_trade_advice_are_caught(self):
        for bad in ("Yields will rise from here [forecast].", "We expect the 10-year yield to move higher [forecast].",
                    "Rates are likely to fall [regime].", "This is bearish for bonds [forecast].",
                    "The desk should sell duration [forecast]."):
            text = self.text.replace("WHY: ", "WHY: " + bad + " ")
            ok, problems = brief.verify(text, self.facts)
            self.assertFalse(ok, bad)
            self.assertTrue(any("direction" in p for p in problems), bad)

    def test_a_missing_section_or_uncited_section_is_caught(self):
        cut = self.text.split("COUNTERPOINT:")[0] + "CONFIDENCE:" + self.text.split("CONFIDENCE:")[1]
        self.assertFalse(brief.verify(cut, self.facts)[0])
        why_start = self.text.index("WHY:")
        why_end = self.text.index("COUNTERPOINT:")
        uncited = self.text[:why_start] + "WHY: Things look unusual.\n" + self.text[why_end:]
        ok, problems = brief.verify(uncited, self.facts)
        self.assertFalse(ok)
        self.assertTrue(any("cites no fact" in p for p in problems))

    def test_a_good_model_draft_is_used(self):
        calls = []

        def llm(system, user):
            calls.append(system)
            return self.text if system == brief.SYSTEM_PROMPT else "none"
        body, _ = make_record(llm=llm)
        self.assertEqual(body["brief"]["author"], "language model, checked")
        self.assertTrue(body["brief"]["model_attempt"]["passed"])
        self.assertEqual(len(calls), 2)

    def test_a_bad_model_draft_falls_back_to_the_template(self):
        def llm(system, user):
            if system == brief.SYSTEM_PROMPT:
                return self.text.replace("Direction is not forecast.", "Yields will rise by 40 bp.")
            return "Yields will fall 12 bp [forecast]\nThe counterpoint is thin [fed_odds]"
        body, _ = make_record(llm=llm)
        self.assertEqual(body["brief"]["author"], "template")
        self.assertFalse(body["brief"]["model_attempt"]["passed"])
        self.assertTrue(brief.verify(body["brief"]["text"], body["brief"]["facts"])[0])
        reviewer = [n["text"] for n in body["brief"]["challenge"] if n["level"] == "reviewer"]
        self.assertEqual(reviewer, ["The counterpoint is thin"])     # the note with a made-up number is dropped

    def test_a_model_outage_falls_back_to_the_template(self):
        def llm(system, user):
            raise TimeoutError("no answer")
        body, _ = make_record(llm=llm)
        self.assertEqual(body["brief"]["author"], "template")
        self.assertIn("TimeoutError", body["brief"]["model_attempt"]["problems"][0])

    def test_challenge_flags_a_degraded_forecast(self):
        s = synthetic()
        s["move"] = s["move"].loc[:"2026-06-01"]
        body, _ = make_record(series=s)
        fc = body["forecasts"]["month"]
        self.assertTrue(fc["degraded"])
        levels = [n["level"] for n in body["brief"]["challenge"]]
        self.assertIn("warning", levels)
        self.assertEqual(body["inputs"]["move"]["status"], "stale")
        self.assertIn("move (stale)", body["brief"]["text"])

    def test_changes_since_the_last_record(self):
        earlier = synthetic(end="2026-06-23")
        before, _ = desk.build(earlier, CONFIG, "2026-06-23T22:30:00+00:00", commit="abc1234")
        self.assertIsNone(before["changes"])
        after, _ = desk.build(synthetic(), CONFIG, NOW, commit="abc1234", previous=before)
        ch = after["changes"]
        self.assertEqual(ch["previous_as_of"], before["as_of"])
        m = ch["horizons"]["month"]
        self.assertAlmostEqual(m["forecast_change_bp"],
                               round(after["forecasts"]["month"]["forecast_bp"] - before["forecasts"]["month"]["forecast_bp"], 1))
        self.assertEqual(m["flag_changed"], m["flag_before"] != m["flag_now"])
        self.assertIn("[change]", after["brief"]["text"])
        self.assertTrue(brief.verify(after["brief"]["text"], after["brief"]["facts"])[0])
        same_day, _ = desk.build(synthetic(), CONFIG, NOW, commit="abc1234", previous=after)
        self.assertIsNone(same_day["changes"])          # a re-run for the same date is not a change

    def test_brief_carries_the_range_and_flag_history(self):
        ids = {f["id"] for f in self.facts}
        self.assertIn("range", ids)
        self.assertIn("[range]", self.text)

    def test_no_forecast_blocks_the_brief(self):
        rec = copy.deepcopy(self.body)
        rec["forecasts"]["month"] = {"status": "not enough history"}
        out = brief.write(rec, features.FEATURES)
        self.assertTrue(out["text"].startswith("BRIEF BLOCKED"))
        self.assertFalse(out["checks"]["passed"])


class RecordTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = os.path.join(self.tmp.name, "records")
        self.body, _ = make_record()

    def tearDown(self):
        self.tmp.cleanup()

    def _write(self, stamp):
        body = copy.deepcopy(self.body)
        body["id"] = stamp
        sealed = record.seal(body, self.dir)
        record.write(sealed, self.dir)
        return sealed

    def test_chain_links_and_verifies(self):
        a = self._write("20260630T223000Z")
        b = self._write("20260701T223000Z")
        self.assertEqual(a["chain"]["previous_hash"], record.GENESIS)
        self.assertEqual(b["chain"]["previous_hash"], a["chain"]["hash"])
        self.assertEqual(record.verify_chain(self.dir), (True, []))

    def test_an_edited_record_breaks_the_chain(self):
        a = self._write("20260630T223000Z")
        self._write("20260701T223000Z")
        path = os.path.join(self.dir, f"{a['id']}.json")
        with open(path, encoding="utf-8") as fh:
            rec = json.load(fh)
        rec["forecasts"]["month"]["forecast_bp"] += 5
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(rec, fh)
        ok, problems = record.verify_chain(self.dir)
        self.assertFalse(ok)
        self.assertTrue(any("edited after sealing" in p for p in problems))

    def test_a_removed_record_breaks_the_chain(self):
        a = self._write("20260630T223000Z")
        self._write("20260701T223000Z")
        os.remove(os.path.join(self.dir, f"{a['id']}.json"))
        self.assertFalse(record.verify_chain(self.dir)[0])

    def test_the_browser_code_agrees_with_python(self):
        """The page re-checks the chain with JavaScript. Both must compute the same hashes."""
        import shutil
        import subprocess
        node = shutil.which("node")
        script = os.path.join(desk.BASE_DIR, "desk-ui", "scripts", "verify-chain.mjs")
        if not node or not os.path.exists(script):
            self.skipTest("node is not installed")
        a = self._write("20260630T223000Z")
        self._write("20260701T223000Z")
        good = subprocess.run([node, script, self.dir], capture_output=True, text=True, timeout=60)
        self.assertEqual(good.returncode, 0, good.stdout + good.stderr)
        self.assertIn("chain ok: 2", good.stdout)
        path = os.path.join(self.dir, f"{a['id']}.json")
        with open(path, encoding="utf-8") as fh:
            rec = json.load(fh)
        rec["brief"]["text"] += " edited"
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(rec, fh)
        bad = subprocess.run([node, script, self.dir], capture_output=True, text=True, timeout=60)
        self.assertEqual(bad.returncode, 1)
        self.assertIn("edited after sealing", bad.stdout)

    def test_canonical_numbers_match_javascript(self):
        text = record.canonical({"b": [1.0, 19.0, 0.1, -0.0, 1e-7, 1.5e-7, 1e21, 123456789.125, True, None], "a": 0.000001})
        self.assertEqual(text, '{"a":0.000001,"b":[1,19,0.1,0,1e-7,1.5e-7,1e+21,123456789.125,true,null]}')
        with self.assertRaises(ValueError):
            record.canonical({"x": float("nan")})

    def test_records_are_never_overwritten(self):
        self._write("20260630T223000Z")
        with self.assertRaises(FileExistsError):
            self._write("20260630T223000Z")

    def test_restricted_values_are_not_in_the_record(self):
        text = json.dumps(self.body)
        self.assertIsNone(self.body["inputs"]["move"]["latest_value"])
        self.assertIsNone(self.body["inputs"]["vix"]["latest_value"])
        for fc in self.body["forecasts"].values():
            for c in fc["contributions"]:
                if c["id"] in desk.RESTRICTED_FEATURES:
                    self.assertIsNone(c["value"])
                    self.assertNotIn("history_mean", c)
                else:
                    self.assertIsNotNone(c["value"])
        latest_move = synthetic()["move"].iloc[-1]
        self.assertNotIn(f"{latest_move:.3f}", text)

    def test_record_and_replay_are_plain_json(self):
        body, replay_out = make_record()
        json.loads(json.dumps(body, allow_nan=False))
        json.loads(json.dumps(replay_out, allow_nan=False))
        self.assertEqual(set(replay_out["horizons"]), {"month", "week"})
        self.assertEqual(len(replay_out["market"]["dates"]), len(replay_out["market"]["us10y"]))

    def test_monitor_keeps_restricted_history_out(self):
        _, replay_out = make_record()
        rows = {r["id"]: r for r in replay_out["monitor"]["signals"]}
        self.assertEqual(set(rows), set(CONFIG["candidates"]))
        for name in desk.RESTRICTED_FEATURES:
            self.assertIsNone(rows[name]["history"])
            self.assertIsNone(rows[name]["value"])
            self.assertIsNotNone(rows[name]["unusual"])       # today's standing is a derived number
        self.assertGreater(len(rows["vol_10y"]["history"]["dates"]), 100)
        self.assertEqual(rows["move_level"]["status"]["month"], "admit")
        self.assertNotIn("move", replay_out["market"])


class SourceTests(unittest.TestCase):
    def test_yahoo_chart_parser(self):
        text = json.dumps({"chart": {"result": [{"timestamp": [1764547200, 1764633600, 1764720000],
                                                 "indicators": {"quote": [{"close": [90.5, None, 89.4]}]}}]}})
        rows = desk_sources.parse_yahoo_chart(text, "move", "test")
        self.assertEqual([(r.date, r.value) for r in rows], [("2025-12-01", 90.5), ("2025-12-03", 89.4)])
        with self.assertRaises(ValueError):
            desk_sources.parse_yahoo_chart(json.dumps({"chart": {"result": []}}), "move", "test")

    def test_licences(self):
        self.assertEqual(desk_sources.MoveIndex.licence, RESTRICTED)
        self.assertEqual(desk_sources.Vix.licence, RESTRICTED)
        self.assertEqual(desk_sources.Cpi.licence, PUBLIC)

    def test_restricted_readings_stay_in_memory(self):
        class Secret(Plugin):
            name, title, licence, series = "secret", "Secret", RESTRICTED, ("s",)

            def fetch(self, since=None):
                return [Reading("s", "2026-01-02", 5.0, "test")]

        class Open(Plugin):
            name, title, licence, series = "open", "Open", PUBLIC, ("o",)

            def fetch(self, since=None):
                return [Reading("o", "2026-01-02", 7.0, "test")]

        class Broken(Plugin):
            name, title, licence, series = "broken", "Broken", PUBLIC, ("b",)

            def fetch(self, since=None):
                raise RuntimeError("source is down")

        with tempfile.TemporaryDirectory() as d:
            report, memory = desk.collect([Secret(), Open(), Broken()], d, NOW)
            self.assertEqual(sorted(os.listdir(d)), ["o.csv", "sources.json"])
            self.assertEqual(float(memory["s"].iloc[0]), 5.0)
            self.assertTrue(report[2]["status"].startswith("failed"))

    def test_kalshi_summary(self):
        out = kalshi_fed.summarise(KALSHI_FIXTURE, 4.0)
        self.assertEqual(out["most_likely_rate"], 4.25)
        self.assertEqual(out["most_likely_label"], "a 0.25-point increase")
        self.assertAlmostEqual(out["most_likely_probability"], 0.94)
        self.assertAlmostEqual(sum(o["probability"] for o in out["outcomes"]), 1.0, places=1)
        self.assertEqual(out["meeting_date"], "2026-12-09")
        self.assertEqual(kalshi_fed._ticker_month("KXFED-26DEC"), (2026, 12))
        self.assertIsNone(kalshi_fed._ticker_month("nonsense"))
        with self.assertRaises(ValueError):
            kalshi_fed.summarise(KALSHI_FIXTURE[:2], 4.0)


if __name__ == "__main__":
    unittest.main()
