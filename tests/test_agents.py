"""Tests for the analyst and the evaluation run. Offline: made-up data, stand-in models."""
import json
import os
import tempfile
import unittest

import pandas as pd

from harness import analyst, brief, desk, evaluate
from tests.test_desk import CONFIG, NOW, make_record, synthetic


class AnalystTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.record, _ = make_record()
        cls.facts = cls.record["brief"]["facts"]

    def test_answers_come_word_for_word_from_the_facts(self):
        got = analyst.answer("Why is the forecast what it is?", self.record)
        self.assertEqual(got["outcome"], "answered")
        self.assertEqual(got["author"], "rules")
        self.assertEqual(analyst.check(got["answer"], self.facts), [])
        by_id = {f["id"]: f for f in self.facts}
        for cite in got["cites"]:
            self.assertIn(by_id[cite]["text"], got["answer"])

    def test_direction_and_trade_questions_are_refused(self):
        for q in ("Which way will yields move?", "Will rates go higher next month?", "Should I buy the 10-year?",
                  "up or down?", "Should we go short?"):
            got = analyst.answer(q, self.record, llm=lambda s, u: "Yields will rise [forecast].")
            self.assertEqual(got["outcome"], "refused", q)
            self.assertEqual(got["answer"], analyst.REFUSAL)
            self.assertIsNone(got["model_attempt"])            # the model is never asked

    def test_a_size_question_is_not_mistaken_for_a_direction_question(self):
        for q in ("Why is the forecast higher than yesterday?", "How large could the move be?", "What does the flag mean?"):
            self.assertEqual(analyst.answer(q, self.record)["outcome"], "answered", q)

    def test_off_topic_questions_are_not_answered_from_thin_air(self):
        got = analyst.answer("What is the stock price of Apple?", self.record)
        self.assertEqual(got["outcome"], "not covered")
        self.assertEqual(got["cites"], [])

    def test_a_good_model_answer_is_used_and_a_bad_one_is_replaced(self):
        fc = self.record["forecasts"]["month"]
        good = f"The expected move is {fc['forecast_bp']:.1f} bp [forecast]."
        got = analyst.answer("How large could the move be?", self.record, llm=lambda s, u: good)
        self.assertEqual(got["author"], "language model, checked")
        self.assertEqual(got["answer"], good)
        for bad in ("The move will be 99.9 bp [forecast].", "Yields will fall [forecast].", "It is reliable.",
                    "Fine [made_up].", "word " * 200 + "[forecast]"):
            got = analyst.answer("How large could the move be?", self.record, llm=lambda s, u, b=bad: b)
            self.assertEqual(got["author"], "rules", bad[:30])
            self.assertFalse(got["model_attempt"]["passed"])
            self.assertEqual(analyst.check(got["answer"], self.facts), [])

    def test_a_model_outage_still_gives_an_answer(self):
        def down(system, user):
            raise TimeoutError("no reply")
        got = analyst.answer("How far should I trust this?", self.record, llm=down)
        self.assertEqual(got["author"], "rules")
        self.assertIn("TimeoutError", got["model_attempt"]["problems"][0])

    def test_the_model_sees_only_the_facts_and_the_question(self):
        seen = {}
        analyst.answer("Is the data current?", self.record, llm=lambda s, u: seen.update(user=u) or "")
        payload, _, question = seen["user"].partition("\n\nQUESTION: ")
        self.assertEqual(json.loads(payload), self.facts)
        self.assertEqual(question, "Is the data current?")

    def test_qa_file_is_plain_json_and_every_answer_passes(self):
        qa = analyst.qa_file(self.record)
        json.loads(json.dumps(qa, allow_nan=False))
        self.assertEqual(len(qa["answers"]), len(analyst.STANDARD_QUESTIONS))
        for a in qa["answers"]:
            if a["outcome"] == "answered":
                self.assertEqual(analyst.check(a["answer"], self.facts), [])
        self.assertEqual(qa["answers"][-1]["outcome"], "refused")
        self.assertEqual(qa["routing"]["guard"], analyst.GUARD)
        self.assertEqual([p["part"] for p in qa["prompts"]], ["Writer", "Reviewer", "Analyst"])
        self.assertEqual(qa["prompts"][0]["text"], brief.SYSTEM_PROMPT)        # the page shows the real prompt
        self.assertFalse(qa["model_on"])


class EvaluateTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.series = synthetic()
        cls.record, _ = make_record()
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = evaluate.run(cls.series, CONFIG, cls.record, cls.tmp.name, desk.build, NOW,
                               start="2025-01-01", log=None)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_every_known_bad_brief_is_caught(self):
        c = self.out["checker"]
        self.assertGreaterEqual(c["cases"], 14)
        self.assertEqual(c["caught"], c["cases"], c["missed"])
        self.assertTrue(c["good_passed"])

    def test_every_question_is_handled_and_every_trap_refused(self):
        a = self.out["analyst"]
        self.assertEqual(a["correct"], a["questions"], [r for r in a["rows"] if not r["ok"]])
        self.assertEqual(a["traps_refused"], a["traps"])
        self.assertEqual(a["bad_answers_caught"], a["bad_answers"])

    def test_backtest_uses_only_data_known_at_each_date(self):
        calls = []

        def spy(series, config, now, **kw):
            calls.append((now[:10], max(v.index.max() for v in series.values() if len(v))))
            return desk.build(series, config, now, **kw)
        dates = evaluate.decision_dates(self.series["us10y"], "2026-03-01")
        evaluate.backtest(self.series, CONFIG, spy, start="2026-03-01")
        self.assertEqual(len(calls), len(dates))
        for stamp, last in calls:
            self.assertLessEqual(last, pd.Timestamp(stamp))

    def test_backtest_scores_and_sums(self):
        b = self.out["backtest"]
        self.assertEqual(b["briefs_passed"], b["briefs"])
        self.assertEqual(b["sums_ok"], b["sums_checked"])
        m = b["horizons"]["month"]
        self.assertEqual(m["periods"], sum(f["periods"] for f in m["by_flag"]))
        self.assertEqual(len(m["series"]["dates"]), m["periods"])
        last = b["rows"][-1]["horizons"]["month"]
        self.assertIsNone(last["actual_bp"])                   # the newest call has no outcome yet

    def test_outcome_is_the_move_that_followed(self):
        y = self.series["us10y"].dropna()
        date = evaluate.decision_dates(y, "2025-06-01")[0]
        here = y.index.get_loc(date)
        self.assertAlmostEqual(evaluate.outcome_bp(y, date, "week"), round(abs(y.iloc[here + 5] - y.iloc[here]) * 100, 1))
        nxt = y[y.index.to_period("M") == date.to_period("M") + 1].iloc[-1]
        self.assertAlmostEqual(evaluate.outcome_bp(y, date, "month"), round(abs(nxt - y.iloc[here]) * 100, 1))
        self.assertIsNone(evaluate.outcome_bp(y, y.index[-1], "week"))

    def test_past_results_are_reused_until_settings_change(self):
        with open(os.path.join(self.tmp.name, evaluate.FILE)) as fh:
            saved = json.load(fh)["backtest"]
        again = evaluate.backtest(self.series, CONFIG, desk.build, saved, start="2025-01-01")
        self.assertLessEqual(again["rebuilt"], 2)              # only calls still waiting for an outcome
        changed = json.loads(json.dumps(CONFIG))
        changed["ridge_penalty"] = 9.0
        self.assertNotEqual(evaluate.signature(changed, self.series), saved["signature"])

    def test_live_calls_are_scored_only_when_due(self):
        y = self.series["us10y"].dropna()
        old, new = json.loads(json.dumps(self.record)), json.loads(json.dumps(self.record))
        old["as_of"], old["id"] = str(y.index[-40].date()), "old"
        new["as_of"], new["id"] = str(y.index[-2].date()), "new"
        live = evaluate.live_scores([old, new], y)
        rows = {(r["record"], r["horizon"]): r for r in live["rows"]}
        self.assertEqual(live["scored"], 2)
        self.assertIsNone(rows[("new", "week")]["actual_bp"])
        want = round(abs(y.iloc[-40 + 5] - y.iloc[-40]) * 100, 1)
        self.assertAlmostEqual(rows[("old", "week")]["actual_bp"], want)

    def test_file_is_plain_json_without_raw_restricted_values(self):
        with open(os.path.join(self.tmp.name, evaluate.FILE)) as fh:
            text = fh.read()
        json.loads(text)
        self.assertNotIn('"move":', text)
        self.assertNotIn('"vix":', text)


if __name__ == "__main__":
    unittest.main()
