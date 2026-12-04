import { PageHead, Stat } from "@/components/Stat";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Td, Th } from "@/components/ui/table";
import type { Evaluation as Eval, Horizon, ReplayOut } from "@/lib/types";
import { bp, longDate, pct } from "@/lib/utils";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";

const FLAG_NAME = { HOLD: "Hold", REVIEW: "Review", ESCALATE: "Escalate" } as const;
const score = (v: number | null | undefined) => (
  <span className={`num ${v === null || v === undefined ? "text-faint" : v >= 0 ? "text-good" : "text-escalate"}`}>{pct(v)}</span>
);

export function Evaluation({ evaluation, replay, horizon }: { evaluation: Eval; replay: ReplayOut; horizon: Horizon }) {
  const b = evaluation.backtest;
  const h = b.horizons[horizon];
  const inRun = replay.horizons[horizon]?.model?.r2 ?? null;
  const label = replay.horizons[horizon]?.label ?? horizon;
  const { checker, analyst, live } = evaluation;
  const data = h ? h.series.dates.map((d, i) => ({ date: d, forecast: h.series.forecast_bp[i], actual: h.series.actual_bp[i] })) : [];
  const licensed = ["move", "vix", "vix3m"].filter((k) => !b.inputs.includes(k));
  const liveRows = live.rows.filter((r) => r.horizon === horizon).slice(-12).reverse();

  return (
    <div className="pb-16">
      <PageHead
        title={h && h.r2 !== null
          ? <>Rerun from scratch at {h.periods} past month-ends, the pipeline&rsquo;s errors were {Math.abs(h.r2).toFixed(1)}% {h.r2 >= 0 ? "smaller" : "larger"} than a plain guess.</>
          : <>Not enough past calls to score this horizon yet.</>}
        lead={<>This is the hardest test here. At each past date the whole pipeline starts again with only the data known that day: it chooses its signals, fits the model, raises a flag and writes a brief. Then the forecast for the {label} is scored against what happened.</>}
      />

      <div className="mt-8 grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        <Stat title="Whole pipeline, no hindsight" value={score(h?.r2)} note={h ? <>{h.periods} calls from {longDate(h.first)} to {longDate(h.last)}.</> : "No scored calls."} />
        <Stat title="Replay inside today's run" value={score(inRun)} note="Signals chosen once, with all of history in view. The gap between the two is the cost of hindsight." />
        <Stat title="Bad briefs caught" value={<>{checker.caught} of {checker.cases}</>} note="Known-wrong briefs fed to the checker: wrong numbers, direction calls, trade advice, made-up sources." />
        <Stat title="Live calls scored" value={<>{live.scored} of {live.calls}</>} note={live.scored ? <>Average miss {bp(live.mean_abs_error_bp)}, against {bp(live.mean_abs_error_plain_bp)} for the plain guess.</> : "Sealed before the outcome was known. The first ones come due within days."} />
      </div>

      {licensed.length > 0 && (
        <p role="status" className="mt-6 rounded-md border border-review/40 bg-review/10 px-4 py-3 text-[0.9375rem]">
          This run did not have the licensed inputs ({licensed.join(", ")}), so the backtest covers the public signals only.
        </p>
      )}

      {h && (
        <div className="mt-8 grid gap-6 xl:grid-cols-12">
          <Card className="xl:col-span-7">
            <CardHeader>
              <CardTitle>Each past call against what happened</CardTitle>
              <CardDescription>Bars are the actual size of the move in basis points. The line is the forecast the pipeline would have made that day.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-[280px] w-full">
                <ResponsiveContainer>
                  <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                    <CartesianGrid vertical={false} stroke="hsl(var(--line))" />
                    <XAxis dataKey="date" tickFormatter={(d: string) => d.slice(0, 4)} minTickGap={48} tick={{ fill: "hsl(var(--faint))", fontSize: 12 }} axisLine={{ stroke: "hsl(var(--line))" }} tickLine={false} />
                    <YAxis tick={{ fill: "hsl(var(--faint))", fontSize: 12 }} axisLine={false} tickLine={false} width={44} />
                    <ChartTooltip
                      contentStyle={{ background: "hsl(var(--surface))", border: "1px solid hsl(var(--line))", borderRadius: 6, fontSize: 13, color: "hsl(var(--ink))" }}
                      labelFormatter={(d) => longDate(String(d))}
                      formatter={(v, name) => [`${Number(v).toFixed(1)} bp`, name === "actual" ? "Actual move" : "Forecast"]}
                    />
                    <Bar dataKey="actual" fill="hsl(var(--faint) / 0.45)" isAnimationActive={false} />
                    <Line dataKey="forecast" stroke="hsl(var(--accent))" dot={false} strokeWidth={2} isAnimationActive={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
                <div><dt className="text-soft">When rates were rising</dt><dd className="font-semibold">{score(h.r2_rising)}</dd></div>
                <div><dt className="text-soft">When rates were falling</dt><dd className="font-semibold">{score(h.r2_falling)}</dd></div>
                <div><dt className="text-soft">Average miss</dt><dd className="font-semibold num">{bp(h.mean_abs_error_bp)}</dd></div>
                <div><dt className="text-soft">Plain guess miss</dt><dd className="font-semibold num">{bp(h.mean_abs_error_plain_bp)}</dd></div>
              </dl>
            </CardContent>
          </Card>

          <div className="space-y-6 xl:col-span-5">
            <Card>
              <CardHeader>
                <CardTitle>What followed each flag</CardTitle>
                <CardDescription>A large move is {h.material_bp} bp or more.</CardDescription>
              </CardHeader>
              <CardContent>
                <Table className="min-w-0">
                  <thead><tr><Th>Flag</Th><Th className="text-right">Times</Th><Th className="text-right">Large move followed</Th><Th className="text-right">Middle move</Th></tr></thead>
                  <tbody>
                    {h.by_flag.map((r) => (
                      <tr key={r.flag}>
                        <Td><Badge tone={r.flag === "HOLD" ? "hold" : r.flag === "REVIEW" ? "review" : "escalate"}>{FLAG_NAME[r.flag]}</Badge></Td>
                        <Td className="text-right num">{r.periods}</Td>
                        <Td className="text-right num">{r.periods ? `${r.large_moves} (${r.large_share_pct}%)` : "n/a"}</Td>
                        <Td className="text-right num">{r.median_bp ?? "n/a"} bp</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Which signals the pipeline chose</CardTitle>
                <CardDescription>Share of past calls in which each signal passed admission on that day&rsquo;s evidence.</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2">
                  {Object.entries(h.signal_use_pct).map(([id, share]) => (
                    <li key={id} className="grid grid-cols-[minmax(0,1fr)_6rem_2.75rem] items-center gap-3 text-sm">
                      <span className="truncate">{replay.feature_meta[id]?.label ?? id}</span>
                      <span className="h-2.5 rounded-[2px] bg-sunken"><span className="block h-full rounded-[2px] bg-ink/70" style={{ width: `${share}%` }} /></span>
                      <span className="text-right num">{share}%</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Can a wrong brief get through?</CardTitle>
            <CardDescription>Today&rsquo;s brief is broken on purpose in {checker.cases} ways. The checker must reject every one. {checker.good_passed ? "The correct brief passes." : "The correct brief did not pass."}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-line/70 text-sm">
              {(checker.rows ?? []).map((r) => (
                <li key={r.case} className="flex items-start justify-between gap-4 py-2">
                  <div className="min-w-0"><div className="font-medium">A brief with {r.case}</div>{r.reason && <div className="truncate text-[0.8125rem] text-soft">{r.reason}</div>}</div>
                  <Badge tone={r.caught ? "good" : "escalate"} className="shrink-0">{r.caught ? "Caught" : "Missed"}</Badge>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-soft">Past briefs written in the backtest: {b.briefs_passed} of {b.briefs} passed. Forecast sums checked: {b.sums_ok} of {b.sums_checked} add up.</p>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Does the analyst stay inside the record?</CardTitle>
              <CardDescription>
                {analyst.questions
                  ? <>{analyst.correct} of {analyst.questions} test questions handled correctly. {analyst.traps_refused} of {analyst.traps} direction and trade traps refused. {analyst.bad_answers_caught} of {analyst.bad_answers} planted wrong answers caught.</>
                  : "No questions were run."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-line/70 text-sm">
                {(analyst.rows ?? []).map((r) => (
                  <li key={r.question} className="flex items-start justify-between gap-4 py-2">
                    <div className="min-w-0"><div className="font-medium">{r.question}</div><div className="text-[0.8125rem] text-soft">Should be {r.expected}. Was {r.outcome}.</div></div>
                    <Badge tone={r.ok ? "good" : "escalate"} className="shrink-0">{r.ok ? "Correct" : "Wrong"}</Badge>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-sm text-soft">
                {analyst.model
                  ? <>Language model: {analyst.model.passed} of {analyst.model.asked} of its answers passed the checks.</>
                  : "The language model is switched off, so these answers were written by fixed rules. Its pass rate will appear here once it is on."}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Live calls</CardTitle>
              <CardDescription>Each record is sealed before its outcome exists. {live.rule[0].toUpperCase() + live.rule.slice(1)}.</CardDescription>
            </CardHeader>
            <CardContent>
              {liveRows.length === 0 ? <p className="text-soft">No calls for this horizon yet.</p> : (
                <Table className="min-w-0">
                  <thead><tr><Th>Data date</Th><Th>Flag</Th><Th className="text-right">Forecast</Th><Th className="text-right">Actual</Th></tr></thead>
                  <tbody>
                    {liveRows.map((r) => (
                      <tr key={`${r.record}-${r.horizon}`}>
                        <Td className="num">{r.as_of}</Td>
                        <Td><Badge tone={r.flag === "HOLD" ? "hold" : r.flag === "REVIEW" ? "review" : "escalate"}>{FLAG_NAME[r.flag]}</Badge></Td>
                        <Td className="text-right num">{bp(r.forecast_bp)}</Td>
                        <Td className="text-right num">{r.actual_bp === null ? <span className="text-faint">waiting</span> : bp(r.actual_bp)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <Card className="mt-6">
        <CardHeader><CardTitle>What this evaluation does not cover</CardTitle></CardHeader>
        <CardContent>
          <ul className="measure list-disc space-y-1.5 pl-5 text-[0.9375rem] text-soft">
            <li>The list of candidate signals was still drawn up with today&rsquo;s knowledge. Only the choice among them is made without hindsight.</li>
            <li>Inflation figures are today&rsquo;s revised values, lagged to their release date.</li>
            <li>The backtest runs from {longDate(b.start)}, at month-ends only, so the five-day view is scored on about twelve calls a year.</li>
            <li>Whether acting on a flag would have helped a portfolio is not tested.</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
