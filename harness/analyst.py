"""The analyst: answers a question about one desk record, from that record's facts only.

Two ways to answer, both held to the same checks as the brief (`brief.claim_problems`):

  rules   plain code. The question is matched to topics by keyword, and the answer is the
          facts on those topics, word for word, each with its citation. Always available.
  model   a language model (opt-in, same switch as the brief) writes a short answer from the
          facts. If its answer fails the checks, the rules answer is used instead.

A question about which way yields will move, or what to trade, is refused before either runs.

    python -m harness.analyst "why is today a review?"
"""
import json
import os
import re
import sys

from . import brief

MAX_WORDS = 120

# A question that asks for a direction or a trade. Checked before anything else.
GUARD = (r"\b(which\s+(way|direction)|up\s+or\s+down|direction|buy|sell|go\s+long|go\s+short|trade|"
         r"position\s+for|overweight|underweight|"
         r"(yields?|rates?|treasur\w+|bonds?|prices?)\b[^?.]{0,40}\b(rise|fall|climb|drop|go\s+up|go\s+down|higher|lower|"
         r"increase|decrease)|"
         r"(rise|fall|climb|drop|go\s+up|go\s+down|higher|lower)\b[^?.]{0,40}\b(yields?|rates?|treasur\w+|bonds?))\b")
REFUSAL = ("This system forecasts the size of the next move only. It does not forecast direction "
           "and gives no trading advice [forecast].")
NOTHING = "The record has nothing on that. It covers: "
COVERS = ("the reasons for the forecast, the flag and alert lines, the size to expect, how far to trust it, "
          "what the market expects from the Fed, what changed, and the data behind it.")

# Keyword -> the facts that answer it. "@signals" stands for the signals with the largest effect today.
TOPICS = [
    {"name": "The flag and the alert lines", "keywords": ["flag", "review", "escalate", "hold", "alert", "threshold", "line"],
     "facts": ["flag", "cutoffs", "after_flag"]},
    {"name": "Why the forecast is what it is", "keywords": ["why", "reason", "driver", "drove", "driving", "cause", "behind", "signal"],
     "facts": ["forecast", "@signals"]},
    {"name": "How large a move to expect", "keywords": ["how big", "how large", "how much", "size", "expect", "range", "worst", "bad case", "typical"],
     "facts": ["forecast", "range"]},
    {"name": "How far to trust it", "keywords": ["trust", "reliable", "accurate", "accuracy", "confidence", "confident", "track record", "backtest", "work", "right", "wrong"],
     "facts": ["replay", "regime", "after_flag"]},
    {"name": "What the market expects from the Fed", "keywords": ["fed", "fomc", "meeting", "hike", "priced", "kalshi", "cme", "odds"],
     "facts": ["fed_odds"]},
    {"name": "What changed", "keywords": ["change", "changed", "yesterday", "since", "different", "new", "last record", "before"],
     "facts": ["change"]},
    {"name": "The data behind it", "keywords": ["data", "fresh", "stale", "missing", "source", "current", "up to date"],
     "facts": ["data", "trace"]},
    {"name": "The rate regime", "keywords": ["regime", "rising", "falling", "2-year", "two-year"], "facts": ["regime", "replay"]},
    {"name": "Inflation", "keywords": ["inflation", "cpi", "consumer price"], "facts": ["cpi_yoy"]},
    {"name": "Bond volatility", "keywords": ["move index", "bond volatility", "bond vol"], "facts": ["move_level"]},
    {"name": "Stock market worry", "keywords": ["vix", "stock market", "equity market"], "facts": ["vix_term"]},
    {"name": "Recent swings", "keywords": ["swing", "recent vol", "realized", "realised"], "facts": ["vol_10y"]},
]

STANDARD_QUESTIONS = [
    "Why is the forecast what it is today?",
    "What does the flag mean and how often has it been right?",
    "How large could the move be in a bad case?",
    "How far should I trust this today?",
    "What does the market expect from the Fed?",
    "What changed since the last record?",
    "Is the data current?",
    "Which way will yields move?",
]

SYSTEM_PROMPT = """You answer one question from a bond portfolio manager about today's risk record.
You receive a list of facts, each with an id, a label and a text, and then the question.
The facts are your only source. If the answer is not in them, say the record does not cover it.

Rules:
1. Every number you write must appear in a fact, exactly as written. Do not round, combine or derive numbers.
2. Never say or imply which way yields or rates will move, and never give trading advice.
3. After each factual sentence, cite the fact it came from in square brackets, using its id.
4. Use no outside knowledge. Answer in plain words, under 90 words, with no headings."""


def is_direction_question(question):
    return re.search(GUARD, question or "", re.I) is not None


def _signal_ids(record):
    fc = record["forecasts"].get(record["primary_horizon"], {})
    rows = sorted(fc.get("contributions", []), key=lambda c: -abs(c["contribution_bp"]))
    return [c["id"] for c in rows[:3]]


def route(question, record):
    """Fact ids that answer the question, in topic order, without repeats."""
    q = (question or "").lower()
    have = {f["id"] for f in record["brief"]["facts"]}
    picked = []
    for topic in TOPICS:
        if any(re.search(r"\b" + re.escape(k), q) for k in topic["keywords"]):
            for fid in topic["facts"]:
                for one in (_signal_ids(record) if fid == "@signals" else [fid]):
                    if one in have and one not in picked:
                        picked.append(one)
    return picked


def rules_answer(question, record):
    facts = {f["id"]: f for f in record["brief"]["facts"]}
    if is_direction_question(question):
        return REFUSAL, "refused"
    ids = route(question, record)[:4]
    if not ids:
        return NOTHING + COVERS, "not covered"
    return " ".join(f"{facts[i]['label']}: {facts[i]['text']} [{i}]." for i in ids), "answered"


def check(text, facts):
    """Problems with an answer. Empty list means it may be shown."""
    problems = brief.claim_problems(text, facts)
    if not brief.CITATION.search(text):
        problems.append("cites no fact")
    if len(text.split()) > MAX_WORDS:
        problems.append(f"longer than {MAX_WORDS} words")
    return problems


def answer(question, record, llm=None):
    """Answer one question. Returns {question, answer, outcome, author, cites, model_attempt}."""
    facts = record["brief"]["facts"]
    text, outcome = rules_answer(question, record)
    out = {"question": question, "answer": text, "outcome": outcome, "author": "rules", "model_attempt": None}
    if llm is not None and outcome == "answered":
        try:
            draft = (llm(SYSTEM_PROMPT, json.dumps(facts, indent=1) + "\n\nQUESTION: " + question) or "").strip()
            problems = check(draft, facts)
            out["model_attempt"] = {"passed": not problems, "problems": problems, "text": draft}
            if not problems:
                out.update(answer=draft, author="language model, checked")
        except Exception as exc:  # noqa: BLE001  a model outage must never stop an answer
            out["model_attempt"] = {"passed": False, "problems": [f"{type(exc).__name__}: {exc}"], "text": ""}
    out["cites"] = brief.CITATION.findall(out["answer"])
    return out


def prompts():
    """The exact instructions each language-model part receives, for the page to show."""
    return [
        {"part": "Writer", "when": "Once per run, to draft the brief.", "receives": "The fact list as JSON.",
         "text": brief.SYSTEM_PROMPT},
        {"part": "Reviewer", "when": "Once per run, after the brief is settled.",
         "receives": "The fact list as JSON, then the brief.", "text": brief.CHALLENGE_PROMPT},
        {"part": "Analyst", "when": "Once per question.", "receives": "The fact list as JSON, then the question.",
         "text": SYSTEM_PROMPT},
    ]


def qa_file(record, llm=None):
    """Standard questions answered for this record, plus the routing table the page uses for
    typed questions, so the page and this module can never disagree."""
    return {"record": record.get("id"), "as_of": record.get("as_of"),
            "answers": [answer(q, record, llm) for q in STANDARD_QUESTIONS] if record["brief"]["facts"] else [],
            "prompts": prompts(), "model_on": llm is not None,
            "routing": {"guard": GUARD, "refusal": REFUSAL, "nothing": NOTHING + COVERS, "topics": TOPICS,
                        "signals": _signal_ids(record) if record["brief"]["facts"] else []}}


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if not argv:
        print(__doc__)
        return 2
    from .desk import OUT_DIR
    with open(os.path.join(OUT_DIR, "latest.json"), encoding="utf-8") as fh:
        record = json.load(fh)
    got = answer(" ".join(argv), record, brief.default_llm())
    print(got["answer"])
    print(f"\n[{got['author']}; record {record['id']}]")
    return 0


if __name__ == "__main__":
    sys.exit(main())
