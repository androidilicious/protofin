# The desk alert

Live page: https://protofin.pages.dev/desk/

## What it does

Each weekday, after the US close, the desk alert answers one question for a bond desk:
**how large could the next move in the 10-year Treasury yield be?**

It gives an expected size in basis points, compares it with an alert line, and writes a
short brief that says which signals pushed the number up or down. Every number in the brief
can be traced to a source, a date and a code commit.

## What it does not do

- **It does not forecast direction.** An exploratory test of 141 public signals found none
  that could say which way the yield would move. The size of the move was predictable.
  The system forecasts size only, and the brief is checked so it cannot imply a direction.
- **It does not give trades.** It says what to review.
- **It does not let a language model produce numbers.** Code computes everything. A language
  model, when switched on, only rewrites those numbers into sentences, and its text is
  rejected if a single number or citation does not match the record.

## How a run works

| Step | What happens | Where |
| --- | --- | --- |
| 1. Collect | Fetch each source. Public data goes to the dated store. Restricted data (MOVE, VIX) is used in memory and never written. | `harness/plugins/desk_sources.py`, `harness/desk.py` |
| 2. Features | Turn raw series into signals, using only what was published by each date. | `harness/features.py` |
| 3. Replay | Re-run history: at each past date, fit on the past and forecast the next move. Decide which signals are admitted. | `harness/replay.py` |
| 4. Forecast | Fit on all known history and forecast today. Show each signal's share. Set the flag. | `harness/forecast.py` |
| 5. Brief | Write the brief, list reasons to doubt it, and check it against the record. | `harness/brief.py` |
| 6. Record | Save everything in one record, chained to the previous record by hash. | `harness/record.py` |

Run it:

```
python -m harness.desk              # fetch, write a new record and the page data
python -m harness.desk --dry-run    # do everything in a temporary folder, write nothing
python -m harness.record            # re-check the record chain
python -m unittest discover -s tests -v
```

## The signals

Candidates are listed in `config/desk.json`. Each one is tested alone against a plain guess:
"the next move will be average-sized". A signal is

- **admitted** if it beats the plain guess and still holds after correcting for the number
  of candidates tried (q at most 0.10),
- put on **watch** if it beats the guess but fails that correction,
- **rejected** otherwise.

The decision for every candidate, with the numbers behind it, is written to
`data/registry/signals.json` on each run and shown on the Track record tab of the page.
The replay reruns with every update, so a signal that stops working is demoted.

Current candidates: MOVE index level, recent swings in the 10-year yield, VIX term structure,
CPI inflation, and the four earlier harness signals (2-year yield change, Fed statement tone,
economic policy uncertainty, geopolitical risk).

### Adding a signal

1. Write a plugin in `harness/plugins/` that returns `Reading` records, and declare its licence.
2. Add the feature to `FEATURES` and `build()` in `harness/features.py`. Use only values dated
   on or before each day, and lag anything that is published late.
3. Add its id to `candidates` in `config/desk.json`.
4. Run the tests and a dry run. The replay decides whether it is admitted.

## The forecast, in one line

```
forecast = average past move + sum over signals of (weight x how unusual the signal is)
```

"How unusual" is the signal's distance from its own long-run average, in standard deviations.
Each term is that signal's contribution in basis points. The contributions and the average
add up to the forecast exactly, and the page shows the sum.

The model is a ridge regression. Its penalty and warm-up length are fixed in config before the
replay runs. They are not tuned on the dates the model is scored on.

## The flag

- **Hold**: the forecast is below the review line.
- **Review**: the forecast is larger than 67% of past forecasts.
- **Escalate**: larger than 90%.

These two lines, the size that counts as a large move, and the primary horizon are
**placeholders**. They express a risk preference and belong to the desk. Change them under
`alert` and `horizons` in `config/desk.json`. The Track record tab shows, for several
settings, how many alerts each would have raised and how many large moves it would have caught.

## The brief and its checks

The brief has six parts: flag, size, why, counterpoint, confidence, trace. Each sentence
cites the fact it rests on.

Before a brief is published, `brief.verify` checks that

1. every number in it appears in the record's facts,
2. every citation names a real fact,
3. nothing says or implies which way yields will move, and nothing reads as a trade,
4. all six parts are present and the factual parts cite something.

By default the brief is written by a fixed template. To let a language model draft it, set
`DESK_LLM=1` and `OPENAI_API_KEY`. If the draft fails any check, or the model is unavailable,
the template is used and the record says so.

## The record and the chain

Each run writes `site/data/desk/records/<id>.json`: every input's source and last date, the
model version and weights, the code commit, the forecast, the alert lines, the flag, the brief
and the result of its checks. Each record stores the hash of the one before it.

- `python -m harness.record` recomputes every hash.
- The Records tab of the page does the same in your browser, with the same code
  (`desk-ui/src/lib/canonical.js`).

Records are never edited or overwritten. An edited or missing record breaks the chain and both
checks say which record.

## Licences

| Source | Stored in the repository? |
| --- | --- |
| Treasury yields, CPI, Fed funds target | Yes. US government data. |
| Policy uncertainty, geopolitical risk | Yes, with attribution. |
| MOVE index (ICE BofA, via Yahoo Finance) | No. Fetched at run time. Only derived numbers are written. |
| VIX, 1-month and 3-month (CBOE, via FRED) | No. Same treatment. |
| Kalshi Fed decision market | Summary probabilities only, shown as context. Not a model input. |

If a restricted source cannot be reached, the forecast is made from the signals that are
available and the page marks it as "reduced inputs".

## The page

Source in `desk-ui/` (React, Tailwind, shadcn-style components). The built page is committed
under `site/desk/` so the existing Cloudflare Pages deploy serves it with no build step.

```
cd desk-ui
npm ci
npm run dev      # local preview, reads site/data/desk/
npm run build    # writes site/desk/
```

## Known limits

- **Selection.** The candidates were chosen after an exploratory pass over 141 signals, and
  signals are admitted on the same history the model is trained on. Scores are likely a
  little optimistic.
- **Revised data.** CPI is today's revised series, lagged 45 days to stand in for its release
  date. True point-in-time data accumulates in the store from now on.
- **Regimes.** On the monthly horizon the model has done worse than the plain guess when the
  2-year yield was falling. The page shows this next to every forecast.
- **The language-model path** is covered by tests with a stand-in model. It has not been run
  against a live model in this repository.
- **Short history for the chain.** The record chain starts in December 2026.

## The desk tool (site/desk)

The page at `/desk/` is a single app with eight views. The address keeps the view (for example `#/signals`), so a view can be linked.

| View | What it answers |
| --- | --- |
| Overview | How large a move to expect, the flag, the typical range, what changed since the last record, the brief, and where each number came from. Prints as a morning note. |
| Signals | Where every candidate signal stands today against its own history, whether it is in the model, and what it adds to the forecast. |
| What-if | What the forecast and flag would be if the signals sat at other readings. Uses the weights in the latest record. Nothing is saved. |
| Portfolio impact | What the expected move means in dollars for a book of a given market value and duration. Kept in the browser only. |
| Track record | The replay: forecast against outcome, what followed each flag, which signals earned a place. |
| Alert settings | What other review and escalate lines, or another large-move size, would have caught. The live settings stay in `config/desk.json`. |
| Records | The sealed records and a check of the hash chain in the browser. |
| Method | The steps from data to record, the limits, and a glossary. |

Extra numbers written by the pipeline for these views:

- `forecast.range`: today's forecast scaled by how past actual moves compared with their forecasts (25th, 50th, 75th, 90th percentile).
- `forecast.after_same_flag` and `model.outcomes_by_flag`: what followed each kind of flag in the replay. Each past flag uses only earlier forecasts.
- `changes`: the difference from the last record for an earlier data date, by signal.
- `site/data/desk/monitor.json`: where each candidate stands today. History is included only for data we may republish. MOVE and VIX carry today's derived standing only.
- `site/data/desk/market.json`: 10-year and 2-year Treasury yields since the start date.

## Agents and evaluation

Code makes every number. The language model parts only read the record's fact list and are held to one check (`brief.claim_problems`): every number must be in the facts, every citation must name a fact, and no direction or trade may be stated.

| Part | File | What it does |
| --- | --- | --- |
| Writer | `harness/brief.py` | Writes the brief from the facts. Falls back to the template if the model's text fails the check. |
| Reviewer | `harness/brief.py` | Adds notes that argue against the brief. Notes that fail the check are dropped. |
| Analyst | `harness/analyst.py` | Answers a question from the facts. Refuses direction and trade questions before any model is asked. Without a model it quotes the matching facts word for word. |
| Checker | `harness/brief.py` | Plain code, no model. |

The model is off by default. Set `DESK_LLM=1` and `OPENAI_API_KEY` in the job's environment to switch it on.

`python -m harness.analyst "why is today a review?"` answers from the latest record. The page's "Ask the record" view uses the routing table in `site/data/desk/qa.json`, written by the same module.

`harness/evaluate.py` runs with every desk run and writes `site/data/desk/eval.json`:

- **Backtest of the whole pipeline.** At each month-end since 2016 the pipeline is rerun with only the data known then, including the choice of signals. Results for past dates are reused until the settings or inputs change.
- **Checker test.** Sixteen known-bad briefs must all be rejected. The desk run exits with an error if one gets through.
- **Analyst test.** Sixteen questions, six of them direction or trade traps, plus five planted wrong answers.
- **Live scores.** Sealed records are scored once their horizon has passed (5 trading days, or 21 for the monthly view).
