"""The desk brief: a short explanation of numbers that code already computed.

Three parts, in the order they run:

  explain    writes the brief from the record's facts. A language model may write it
             (opt-in: DESK_LLM=1 and OPENAI_API_KEY). Otherwise, or whenever the model's
             text fails the checks, a template written here is used.
  challenge  lists reasons to doubt the brief: a borderline flag, a regime where the model
             has done badly, stale or missing inputs. Rules in code; a language model may add
             notes, which pass through the same checks.
  verify     plain code, no model. Every number in the brief must appear in the facts, every
             citation must name a real fact, and nothing may say or imply which way yields
             will move. A brief that fails is not published.

The language model never sees anything except the facts, and never produces a number that
is not already in them.
"""
import json
import os
import re

LABELS = ("FLAG:", "SIZE:", "WHY:", "COUNTERPOINT:", "CONFIDENCE:", "TRACE:")
MAX_WORDS = 300

NUMBER = re.compile(r"\d+(?:[.,:/\-]\d+)*")
UNIT_WORD = re.compile(r"\b\d+-(?:year|month|day|week)s?\b", re.I)
CITATION = re.compile(r"\[([a-z0-9_]+)\]")

DIRECTION_PATTERNS = [
    re.compile(r"\b(yields?|rates?|treasur\w+|prices?)\s+(will|should|may|might|could|"
               r"(?:is|are)\s+(?:set|likely|expected|poised|about)\s+to)\s+"
               r"(rise|fall|climb|drop|increase|decrease|jump|slide|go\s+(?:up|down)|"
               r"(?:move|head|drift)\s+(?:up|down|higher|lower))", re.I),
    re.compile(r"\b(expect\w*|forecast\w*|predict\w*|anticipat\w*|project\w*)\b[^.\n]{0,60}"
               r"\b(yields?|rates?)\b[^.\n]{0,30}\b(rise|fall|higher|lower|increase|decrease|up|down)\b", re.I),
    re.compile(r"\b(bullish|bearish|overweight|underweight)\b", re.I),
    re.compile(r"\b(buy|sell|go\s+long|go\s+short|add\s+duration|cut\s+duration|shorten\s+duration|"
               r"extend\s+duration)\b", re.I),
]


# ------------------------------------------------------------------ facts

def _fmt(x, nd=1):
    return f"{x:.{nd}f}"


def build_facts(record, feature_meta):
    """The only statements the brief may draw on. Each fact has an id, a label and a text."""
    hz = record["primary_horizon"]
    fc = record["forecasts"][hz]
    facts = []

    def add(fid, label, text):
        facts.append({"id": fid, "label": label, "text": text})

    add("flag", "Flag", fc["flag"] + (" (borderline)" if fc.get("borderline") else ""))
    add("forecast", "Expected size of the move",
        f"{_fmt(fc['forecast_bp'])} bp expected over the {fc['label']}, against an average of "
        f"{_fmt(fc['baseline_bp'])} bp")
    if fc.get("range"):
        add("range", "Typical range",
            f"in half of past cases the actual move was below {_fmt(fc['range']['p50_bp'])} bp, and in one case "
            f"in ten it was above {_fmt(fc['range']['p90_bp'])} bp")
    after = fc.get("after_same_flag")
    if after and after.get("large_share_pct") is not None:
        add("after_flag", "What followed this flag before",
            f"after past {fc['flag']} flags a move of {fc['material_move_bp']} bp or more followed "
            f"{_fmt(after['large_share_pct'], 0)}% of the time ({after['large_moves']} of {after['periods']})")
    ch = ((record.get("changes") or {}).get("horizons") or {}).get(hz)
    if ch:
        delta = ch["forecast_change_bp"]
        word = "unchanged" if abs(delta) < 0.05 else f"{'up' if delta > 0 else 'down'} {_fmt(abs(delta))} bp"
        text = (f"the forecast is {word} from {_fmt(ch['forecast_before_bp'])} bp in the record for "
                f"{record['changes']['previous_as_of']}")
        if ch["flag_changed"]:
            text += f"; the flag was {ch['flag_before']}"
        add("change", "Change since the last record", text)
    if fc.get("review_cut_bp") is not None:
        add("cutoffs", "Alert lines",
            f"review at {_fmt(fc['review_cut_bp'])} bp, escalate at {_fmt(fc['escalate_cut_bp'])} bp; "
            f"today's forecast is larger than {fc['percentile']}% of past forecasts")
    for c in fc.get("contributions", []):
        meta = feature_meta.get(c["id"], {})
        side = "above" if c["unusual"] >= 0 else "below"
        verb = "added" if c["contribution_bp"] >= 0 else "removed"
        add(c["id"], meta.get("label", c["id"]),
            f"{_fmt(abs(c['unusual']), 2)} standard deviations {side} its long-run average; "
            f"{verb} {_fmt(abs(c['contribution_bp']))} bp")
    for name in fc.get("signals_dropped", []):
        add(name, feature_meta.get(name, {}).get("label", name), "not available today; left out of the forecast")
    reg = record["regime"]
    if reg["label"] != "unknown":
        direction = "up" if reg["change_pp"] > 0 else "down"
        add("regime", "Rate regime",
            f"the 2-year yield has gone {direction} {_fmt(abs(reg['change_pp']), 2)} points over about six months "
            f"({reg['label']} regime)")
    rp = record.get("replay_summary", {}).get(hz)
    if rp and rp.get("r2") is not None:
        text = (f"over {rp['n']} past decisions the model's errors were {_fmt(rp['r2'])}% smaller than "
                f"the plain average guess")
        if rp.get("r2_rising") is not None and rp.get("r2_falling") is not None:
            def side(v):
                return f"{_fmt(abs(v))}% {'smaller' if v >= 0 else 'larger'}"
            text += (f"; in rising regimes {side(rp['r2_rising'])}, "
                     f"in falling regimes {side(rp['r2_falling'])}")
        add("replay", "Track record", text)
    ctx = record.get("context", {}).get("fed_odds")
    if ctx:
        add("fed_odds", "Market odds for the next Fed decision",
            f"{round(ctx['most_likely_probability'] * 100)}% chance of {ctx['most_likely_label']} "
            f"at the {ctx['meeting_date']} meeting")
    bad = [f"{k} ({v['status']})" for k, v in record["inputs"].items() if v["status"] != "ok"]
    add("data", "Data freshness",
        "all inputs are current" if not bad else "inputs not current: " + ", ".join(sorted(bad)))
    add("trace", "Trace", f"model {record['model']['version']}, commit {record['model']['commit']}, "
                          f"as of {record['as_of']}, record {record['id']}")
    return facts


# ------------------------------------------------------------------ template brief

def _cap(text):
    """Upper-case the first letter only, leaving names such as MOVE and REVIEW as written."""
    return text[:1].upper() + text[1:]


def template_brief(record, facts):
    by_id = {f["id"]: f for f in facts}
    hz = record["primary_horizon"]
    fc = record["forecasts"][hz]
    size = f"SIZE: {_cap(by_id['forecast']['text'])} [forecast]."
    if "range" in by_id:
        size += f" {_cap(by_id['range']['text'])} [range]."
    lines = [f"FLAG: {by_id['flag']['text']}", size + " Direction is not forecast."]

    ranked = sorted(fc.get("contributions", []), key=lambda c: -abs(c["contribution_bp"]))
    why = [f"{by_id[c['id']]['label']} is {by_id[c['id']]['text'].replace('; ', ' and ')} [{c['id']}]."
           for c in ranked[:3] if abs(c["contribution_bp"]) >= 0.05]
    if not why:
        why = ["No signal is far from its average, so the forecast is close to the plain average [forecast]."]
    if "change" in by_id:
        why.append(f"{_cap(by_id['change']['text'])} [change].")
    lines.append("WHY: " + " ".join(why))

    counter = []
    if fc.get("borderline") and "cutoffs" in by_id:
        counter.append(f"The forecast sits within a hair of an alert line ({by_id['cutoffs']['text'].split(';')[0]}) [cutoffs].")
    ctx = record.get("context", {}).get("fed_odds")
    if ctx and ctx["most_likely_probability"] >= 0.8:
        counter.append(f"The market already puts a {by_id['fed_odds']['text']}, so that decision alone "
                       f"would be no surprise [fed_odds].")
    pulls = [c for c in ranked if c["contribution_bp"] <= -0.05]
    if pulls and len(counter) < 2:
        c = pulls[0]
        counter.append(f"{by_id[c['id']]['label']} pulled the forecast the other way "
                       f"({by_id[c['id']]['text'].split('; ')[1]}) [{c['id']}].")
    if not counter:
        counter.append("Nothing in the record argues against the flag [data].")
    lines.append("COUNTERPOINT: " + " ".join(counter[:2]))

    conf = []
    if "regime" in by_id:
        conf.append(f"{_cap(by_id['regime']['text'])} [regime].")
    if "replay" in by_id:
        conf.append(f"{_cap(by_id['replay']['text'])} [replay].")
    if "after_flag" in by_id:
        conf.append(f"{_cap(by_id['after_flag']['text'])} [after_flag].")
    if fc.get("degraded"):
        conf.append("Some signals were missing, so today's forecast uses fewer inputs than usual [data].")
    conf.append(f"{_cap(by_id['data']['text'])} [data].")
    lines.append("CONFIDENCE: " + " ".join(conf))
    lines.append(f"TRACE: {by_id['trace']['text']} [trace]")
    return "\n".join(lines)


# ------------------------------------------------------------------ verify

def _numbers(text):
    text = UNIT_WORD.sub(" ", text)
    return {m.group(0).rstrip(".,:/-") for m in NUMBER.finditer(text)}


def verify(brief, facts, max_words=MAX_WORDS):
    """Check a brief against the facts. Returns (ok, problems)."""
    problems = []
    if not isinstance(brief, str) or not brief.strip():
        return False, ["brief is empty"]
    position = -1
    for label in LABELS:
        found = brief.find(label)
        if found < 0:
            problems.append(f"missing section {label}")
        elif found < position:
            problems.append(f"section {label} is out of order")
        position = max(position, found)
    ids = {f["id"] for f in facts}
    allowed = set()
    for f in facts:
        allowed |= _numbers(f["text"]) | _numbers(f["label"])
    cited = CITATION.findall(brief)
    for c in cited:
        if c not in ids:
            problems.append(f"citation [{c}] does not name a fact in the record")
    body = CITATION.sub(" ", brief)
    for n in sorted(_numbers(body) - allowed):
        problems.append(f"number {n} is not in the record")
    for pattern in DIRECTION_PATTERNS:
        m = pattern.search(body)
        if m:
            problems.append(f"states a direction or a trade: '{m.group(0)}'")
    for label in ("WHY:", "COUNTERPOINT:", "CONFIDENCE:"):
        start = brief.find(label)
        if start < 0:
            continue
        end = min([brief.find(l, start + 1) for l in LABELS if brief.find(l, start + 1) > 0] or [len(brief)])
        if not CITATION.search(brief[start:end]):
            problems.append(f"section {label} cites no fact")
    if len(brief.split()) > max_words:
        problems.append(f"longer than {max_words} words")
    return (not problems), problems


# ------------------------------------------------------------------ challenge

def challenge_notes(record):
    """Reasons to doubt the brief, from rules. Each note cites the fact it rests on."""
    hz = record["primary_horizon"]
    fc = record["forecasts"][hz]
    notes = []

    def note(level, text, cite):
        notes.append({"level": level, "text": text, "cite": cite})

    if fc.get("borderline"):
        note("caution", "The flag is borderline: a small change in any input could move it across an alert line.",
             "cutoffs")
    rp = record.get("replay_summary", {}).get(hz) or {}
    reg = record["regime"]["label"]
    if reg in ("rising", "falling") and rp.get(f"r2_{reg}") is not None and rp[f"r2_{reg}"] < 0:
        note("warning", f"Rates are in a {reg} regime, where this model has done worse than the plain "
                        f"average guess. Give the reading less weight.", "replay")
    if fc.get("degraded"):
        note("warning", "One or more admitted signals were missing today, so the forecast uses fewer "
                        "inputs than the replay tested: " + ", ".join(fc["signals_dropped"]) + ".", "data")
    stale = sorted(k for k, v in record["inputs"].items() if v["status"] != "ok")
    if stale:
        note("warning", "Inputs that are stale or missing: " + ", ".join(stale) + ".", "data")
    if fc["flag"] != "HOLD" and fc.get("forecast_bp") is not None and fc["forecast_bp"] <= fc["baseline_bp"]:
        note("caution", "The forecast is flagged although it is not above the plain average. "
                        "Check the alert lines.", "cutoffs")
    note("info", "The signals were admitted on the same history the model is trained on, and were "
                 "picked for testing after an earlier exploratory pass. Out-of-sample results are "
                 "likely a little optimistic.", "replay")
    note("info", "The forecast is an expected size. It carries no information about direction.", "forecast")
    return notes


# ------------------------------------------------------------------ optional language model

SYSTEM_PROMPT = """You write a short risk brief for a fixed-income portfolio desk.
You explain numbers that code has already computed. You do not forecast, calculate or estimate.

You receive a list of facts, each with an id, a label and a text. The facts are your only
source. If something is not in them, you do not know it.

Rules:
1. Every number you write must appear in a fact, exactly as written there. Do not round,
   combine or derive numbers.
2. Never say or imply which way yields or rates will move. The system forecasts the size of
   a move only. Do not give trading or allocation advice.
3. Report the flag exactly as given.
4. After each factual sentence, cite the fact it came from in square brackets, using its id,
   for example [move_level].
5. Use no outside knowledge about markets, news or the Federal Reserve.

Output plain text under 220 words, with exactly these six labels in this order:
FLAG: the flag
SIZE: the expected size against the average and the typical range, then the sentence "Direction is not forecast."
WHY: up to three sentences on the signals with the largest contributions.
COUNTERPOINT: one or two sentences on what in the facts argues against the flag.
CONFIDENCE: one or two sentences on the rate regime, the track record and data freshness.
TRACE: the trace fact, unchanged.
Short sentences. No headings other than the six labels."""

CHALLENGE_PROMPT = """You review a risk brief written for a bond desk. You receive the facts and the brief.
List up to three short notes on claims the facts do not support, missing caveats, or anything
that implies a direction for yields. Use only numbers that appear in the facts. Cite fact ids in
square brackets. One note per line. If the brief is sound, reply with the single word: none"""


def default_llm():
    """A callable (system, user) -> text, or None when the language model is switched off."""
    if os.environ.get("DESK_LLM", "0") != "1" or not os.environ.get("OPENAI_API_KEY"):
        return None

    def call(system, user):
        from openai import OpenAI
        client = OpenAI()
        reply = client.chat.completions.create(
            model=os.environ.get("LLM_MODEL", "gpt-4o"), temperature=0,
            messages=[{"role": "system", "content": system}, {"role": "user", "content": user}])
        return reply.choices[0].message.content or ""
    return call


def write(record, feature_meta, llm=None):
    """Build facts, the brief and the challenge notes. Returns the `brief` block of the record."""
    primary = record["forecasts"].get(record["primary_horizon"], {})
    if primary.get("status") != "ok":
        reason = primary.get("status", "no forecast")
        return {"facts": [], "text": f"BRIEF BLOCKED: {reason}.", "author": "none",
                "checks": {"passed": False, "problems": [reason]}, "challenge": [], "model_attempt": None}
    facts = build_facts(record, feature_meta)
    template = template_brief(record, facts)
    ok, problems = verify(template, facts)
    if not ok:      # a bug in this file, not bad data: fail loudly so it is fixed
        raise AssertionError("template brief failed its own checks: " + "; ".join(problems))
    out = {"facts": facts, "text": template, "author": "template", "checks": {"passed": True, "problems": []},
           "challenge": challenge_notes(record), "model_attempt": None}
    if llm is None:
        return out
    payload = json.dumps(facts, indent=1)
    try:
        draft = (llm(SYSTEM_PROMPT, payload) or "").strip()
        good, why = verify(draft, facts)
        out["model_attempt"] = {"passed": good, "problems": why, "text": draft}
        if good:
            out.update(text=draft, author="language model, checked")
    except Exception as exc:  # noqa: BLE001  a model outage must never stop the brief
        out["model_attempt"] = {"passed": False, "problems": [f"{type(exc).__name__}: {exc}"], "text": ""}
    try:
        review = (llm(CHALLENGE_PROMPT, payload + "\n\nBRIEF:\n" + out["text"]) or "").strip()
        for line in [l.strip(" -*\t") for l in review.splitlines() if l.strip()]:
            if line.lower().rstrip(".") == "none":
                continue
            ids = {f["id"] for f in facts}
            allowed = set().union(*[_numbers(f["text"]) | _numbers(f["label"]) for f in facts])
            body = CITATION.sub(" ", line)
            clean = (not (_numbers(body) - allowed)
                     and all(c in ids for c in CITATION.findall(line))
                     and not any(p.search(body) for p in DIRECTION_PATTERNS))
            if clean:
                cites = CITATION.findall(line)
                out["challenge"].append({"level": "reviewer", "text": CITATION.sub("", line).strip(),
                                         "cite": cites[0] if cites else "data"})
    except Exception:  # noqa: BLE001
        pass
    return out
