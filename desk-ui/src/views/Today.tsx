import { Brief, Challenge } from "@/components/Brief";
import { MoveRuler } from "@/components/MoveRuler";
import { Waterfall } from "@/components/Waterfall";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { DeskRecord, Horizon, ReplayOut } from "@/lib/types";
import { DATA_BASE, bp, dateTime, longDate, pct } from "@/lib/utils";

const FLAG_TONE = { HOLD: "hold", REVIEW: "review", ESCALATE: "escalate" } as const;
const FLAG_WORD = {
  HOLD: "Hold. Nothing unusual in the expected size of the move.",
  REVIEW: "Review. The expected move is larger than usual.",
  ESCALATE: "Escalate. The expected move is among the largest on record.",
} as const;

export function Today({ record, replay, horizon }: { record: DeskRecord; replay: ReplayOut; horizon: Horizon }) {
  const fc = record.forecasts[horizon];
  const isPrimary = horizon === record.primary_horizon;
  if (!fc || fc.status !== "ok") {
    return (
      <Card className="mt-8"><CardContent className="pt-6">
        <p className="font-semibold">No forecast for this horizon today.</p>
        <p className="mt-1 text-soft">Reason: {fc?.status ?? "no data"}. The weekday job will try again at its next run.</p>
      </CardContent></Card>
    );
  }
  const past = replay.horizons[horizon]?.series?.forecast_bp ?? [];
  const summary = record.replay_summary[horizon];
  const odds = record.context.fed_odds;
  const notOk = Object.entries(record.inputs).filter(([, v]) => v.status !== "ok");
  const regimeScore = record.regime.label === "rising" ? summary?.r2_rising : record.regime.label === "falling" ? summary?.r2_falling : null;

  return (
    <div className="pb-16">
      {/* the statement */}
      <section className="pt-9 sm:pt-12" aria-labelledby="statement">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-soft">
          <Badge tone={FLAG_TONE[fc.flag]} className="px-2.5 py-1 text-[0.8125rem] font-semibold">
            {fc.flag === "HOLD" ? "Hold" : fc.flag === "REVIEW" ? "Review" : "Escalate"}{fc.borderline ? ", borderline" : ""}
          </Badge>
          <span>Data through {longDate(record.as_of)}</span>
          <span className="text-faint">10-year yield {record.target.latest_percent.toFixed(2)}%</span>
        </div>
        <h1 id="statement" className="mt-4 max-w-[22ch] font-display text-[2.35rem] font-semibold leading-[1.04] tracking-[-0.02em] sm:text-[3.6rem]">
          Expect a move of about <span className="whitespace-nowrap num">{bp(fc.forecast_bp)}</span> over the {fc.label}.
        </h1>
        <p className="measure mt-4 text-lg text-soft">
          {FLAG_WORD[fc.flag]} {fc.percentile !== null && <>Today&rsquo;s figure is larger than {fc.percentile}% of past forecasts. </>}
          An average move is {bp(fc.baseline_bp)}. Which way the yield moves is not forecast.
        </p>
        <MoveRuler forecast={fc} past={past} />
        {(fc.degraded || notOk.length > 0) && (
          <p role="status" className="mt-6 rounded-md border border-escalate/40 bg-escalate/10 px-4 py-3 text-[0.9375rem]">
            <span className="font-semibold text-escalate">Reduced inputs. </span>
            {fc.degraded && <>Left out today: {fc.signals_dropped.map((s) => replay.feature_meta[s]?.label ?? s).join(", ")}. </>}
            {notOk.length > 0 && <>Not current: {notOk.map(([, v]) => `${v.title} (${v.status})`).join(", ")}.</>}
          </p>
        )}
        {!isPrimary && (
          <p className="mt-4 text-sm text-soft">The brief below is written for the {record.forecasts[record.primary_horizon].label} view, the desk&rsquo;s primary horizon.</p>
        )}
      </section>

      <div className="mt-10 grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <Card>
            <CardHeader>
              <CardTitle>What moved the forecast</CardTitle>
              <CardDescription>The average move, plus what each signal adds or removes, equals the forecast. You can check the sum by hand.</CardDescription>
            </CardHeader>
            <CardContent><Waterfall forecast={fc} /></CardContent>
          </Card>

          {isPrimary && (
            <Card>
              <CardHeader>
                <CardTitle>The brief</CardTitle>
                <CardDescription>A short reading of the numbers. It never states a direction and never gives a trade.</CardDescription>
              </CardHeader>
              <CardContent><Brief record={record} /></CardContent>
            </Card>
          )}

          {isPrimary && (
            <Card>
              <CardHeader>
                <CardTitle>Reasons to doubt it</CardTitle>
                <CardDescription>What a sceptical reviewer would raise before acting on this.</CardDescription>
              </CardHeader>
              <CardContent><Challenge notes={record.brief.challenge} /></CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-6 lg:col-span-5">
          <Card>
            <CardHeader><CardTitle>Can this be trusted today?</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div>
                <div className="text-sm text-soft">Rate regime</div>
                <div className="mt-0.5 font-medium">
                  {record.regime.label === "unknown" ? "Unknown" : record.regime.label === "rising" ? "Rising" : "Falling"}
                  {record.regime.change_pp !== null && <span className="font-normal text-soft">: the 2-year yield is {record.regime.change_pp > 0 ? "up" : "down"} {Math.abs(record.regime.change_pp).toFixed(2)} points in six months</span>}
                </div>
              </div>
              {summary?.r2 !== null && summary?.r2 !== undefined && (
                <div>
                  <div className="text-sm text-soft">Track record over {summary.n} past decisions</div>
                  <div className="mt-0.5 font-medium">Errors {Math.abs(summary.r2).toFixed(1)}% {summary.r2 >= 0 ? "smaller" : "larger"} than the plain average guess</div>
                  <div className="mt-2 grid grid-cols-2 gap-3 text-sm">
                    <div className={`rounded-md border px-3 py-2 ${record.regime.label === "rising" ? "border-ink/50" : "border-line"}`}>
                      <div className="text-soft">When rates were rising</div>
                      <div className={`num font-semibold ${(summary.r2_rising ?? 0) >= 0 ? "text-good" : "text-escalate"}`}>{pct(summary.r2_rising)}</div>
                    </div>
                    <div className={`rounded-md border px-3 py-2 ${record.regime.label === "falling" ? "border-ink/50" : "border-line"}`}>
                      <div className="text-soft">When rates were falling</div>
                      <div className={`num font-semibold ${(summary.r2_falling ?? 0) >= 0 ? "text-good" : "text-escalate"}`}>{pct(summary.r2_falling)}</div>
                    </div>
                  </div>
                  {regimeScore !== null && regimeScore !== undefined && regimeScore < 0 && (
                    <p className="mt-2 text-sm text-escalate">In today&rsquo;s regime the model has done worse than the plain average. Give this reading less weight.</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {odds && (
            <Card>
              <CardHeader>
                <CardTitle>What is already priced in</CardTitle>
                <CardDescription>Kalshi market odds for the Fed decision on {longDate(odds.meeting_date)}. Shown for context. It does not feed the forecast.</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2">
                  {odds.outcomes.map((o) => {
                    const delta = o.rate - odds.current_rate;
                    const name = Math.abs(delta) < 0.01 ? "No change" : `${delta > 0 ? "Raise" : "Cut"} to ${o.rate.toFixed(2)}%`;
                    return (
                      <li key={o.rate} className="grid grid-cols-[8.5rem_1fr_3rem] items-center gap-3 text-sm">
                        <span>{name}</span>
                        <span className="h-2.5 rounded-[2px] bg-sunken"><span className="block h-full rounded-[2px] bg-ink/70" style={{ width: `${o.probability * 100}%` }} /></span>
                        <span className="text-right num">{Math.round(o.probability * 100)}%</span>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-3 text-sm text-soft">Current upper bound {odds.current_rate.toFixed(2)}%. A decision the market expects is less likely to move yields on its own.</p>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader><CardTitle>Where the numbers came from</CardTitle></CardHeader>
            <CardContent>
              <ul className="divide-y divide-line/70 text-sm">
                {Object.entries(record.inputs).map(([key, v]) => (
                  <li key={key} className="flex items-start justify-between gap-4 py-2">
                    <div className="min-w-0">
                      <div className="font-medium">{v.title}</div>
                      <div className="text-[0.8125rem] text-soft">{v.source}{!v.stored && ". Used live, never stored"}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <Badge tone={v.status === "ok" ? "good" : "escalate"}>{v.status === "ok" ? "Current" : v.status === "stale" ? "Stale" : "Missing"}</Badge>
                      <div className="mt-0.5 text-[0.8125rem] text-faint num">{v.last_date ?? "no data"}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Trace</CardTitle></CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5 text-sm">
                <dt className="text-soft">Record</dt><dd className="num">#{record.chain.sequence}, {record.id}</dd>
                <dt className="text-soft">Written</dt><dd>{dateTime(record.generated_at)}</dd>
                <dt className="text-soft">Model</dt><dd>{record.model.version}, {record.model.kind}</dd>
                <dt className="text-soft">Code commit</dt><dd className="num">{record.model.commit}</dd>
                <dt className="text-soft">Record hash</dt><dd className="break-all num text-[0.8125rem]">{record.chain.hash}</dd>
              </dl>
              <a className="mt-3 inline-block text-sm font-medium text-accent underline underline-offset-4" href={`${DATA_BASE}records/${record.id}.json`}>Open the full record (JSON)</a>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
