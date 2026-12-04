import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Td, Th } from "@/components/ui/table";
import type { Horizon, Market, ReplayOut } from "@/lib/types";
import { longDate, pValue, pct } from "@/lib/utils";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";

const FLAG_BG = { HOLD: "hsl(var(--hold) / 0.35)", REVIEW: "hsl(var(--review))", ESCALATE: "hsl(var(--escalate))" } as const;
const FLAG_NAME = { HOLD: "Hold", REVIEW: "Review", ESCALATE: "Escalate" } as const;

const STATUS = {
  admit: { tone: "good", word: "Admitted" },
  watch: { tone: "review", word: "Watch" },
  reject: { tone: "neutral", word: "Rejected" },
  unavailable: { tone: "escalate", word: "No data" },
} as const;

const score = (v: number | null | undefined) => (
  <span className={`num ${v === null || v === undefined ? "text-faint" : v >= 0 ? "text-good" : "text-escalate"}`}>{pct(v)}</span>
);

export function TrackRecord({ replay, market, horizon }: { replay: ReplayOut; market: Market | null; horizon: Horizon }) {
  const hz = replay.horizons[horizon];
  if (!hz) return null;
  const m = hz.model;
  const series = hz.series;
  const data = series ? series.dates.map((d, i) => ({ date: d, forecast: series.forecast_bp[i], actual: series.actual_bp[i], average: series.baseline_bp[i] })) : [];
  const flags = series?.flag ?? [];
  const firstFlag = flags.findIndex((f) => f);
  const strip = firstFlag >= 0 && series ? flags.slice(firstFlag).map((f, i) => ({ f, d: series.dates[firstFlag + i] })) : [];
  const step = market ? Math.max(1, Math.floor(market.dates.length / 700)) : 1;
  const yields = market ? market.dates.filter((_, i) => i % step === 0 || i === market.dates.length - 1).map((d) => { const i = market.dates.indexOf(d); return { date: d, ten: market.us10y[i], two: market.us2y[i] }; }) : [];
  const order = { admit: 0, watch: 1, reject: 2, unavailable: 3 } as const;
  const rows = [...hz.candidates].sort((a, b) => order[a.status] - order[b.status] || (b.r2 ?? -999) - (a.r2 ?? -999));

  return (
    <div className="pb-16">
      <section className="pt-9 sm:pt-12">
        <h1 className="max-w-[24ch] font-display text-[2.1rem] font-semibold leading-[1.06] tracking-[-0.02em] sm:text-[3rem]">
          {m && m.r2 !== null
            ? <>Replayed over {m.n} past decisions, the forecast&rsquo;s errors were {Math.abs(m.r2).toFixed(1)}% {m.r2 >= 0 ? "smaller" : "larger"} than a plain guess.</>
            : <>No signal has earned a place for this horizon yet.</>}
        </h1>
        <p className="measure mt-4 text-lg text-soft">
          The plain guess is &ldquo;the next move will be average-sized&rdquo;. At every past date the model saw only what was known that day,
          then forecast the size of the move over the {hz.label}. Decisions run from {longDate(hz.first_date)} to {longDate(hz.last_date)}.
        </p>
      </section>

      {m && (
        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {[
            { k: "When rates were rising", v: score(m.r2_rising), n: "Errors against the plain guess" },
            { k: "When rates were falling", v: score(m.r2_falling), n: "Errors against the plain guess" },
            { k: "Against random sets", v: <span className="num">{m.random_sets.share_beaten_pct ?? "n/a"}%</span>, n: `Share of ${m.random_sets.count} same-size sets it beat` },
          ].map((x) => (
            <div key={x.k} className="border-t-2 border-ink pt-3">
              <div className="text-sm text-soft">{x.k}</div>
              <div className="mt-1 font-display text-3xl font-semibold">{x.v}</div>
              <div className="text-[0.8125rem] text-faint">{x.n}</div>
            </div>
          ))}
        </div>
      )}

      {data.length > 0 && (
        <Card className="mt-8">
          <CardHeader>
            <CardTitle>Forecast size against what happened</CardTitle>
            <CardDescription>Bars are the actual size of each move in basis points. The line is the forecast made beforehand. The dashed line is the plain average guess.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-[320px] w-full">
              <ResponsiveContainer>
                <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                  <CartesianGrid vertical={false} stroke="hsl(var(--line))" />
                  <XAxis dataKey="date" tickFormatter={(d: string) => d.slice(0, 4)} minTickGap={48} tick={{ fill: "hsl(var(--faint))", fontSize: 12 }} axisLine={{ stroke: "hsl(var(--line))" }} tickLine={false} />
                  <YAxis tick={{ fill: "hsl(var(--faint))", fontSize: 12 }} axisLine={false} tickLine={false} width={44} />
                  <ChartTooltip
                    contentStyle={{ background: "hsl(var(--surface))", border: "1px solid hsl(var(--line))", borderRadius: 6, fontSize: 13, color: "hsl(var(--ink))" }}
                    labelFormatter={(d) => longDate(String(d))}
                    formatter={(v, name) => [`${Number(v).toFixed(1)} bp`, name === "actual" ? "Actual move" : name === "forecast" ? "Forecast" : "Plain average"]}
                  />
                  <Bar dataKey="actual" fill="hsl(var(--faint) / 0.45)" isAnimationActive={false} />
                  <Line dataKey="average" stroke="hsl(var(--ink) / 0.55)" strokeDasharray="5 4" dot={false} strokeWidth={1.25} isAnimationActive={false} />
                  <Line dataKey="forecast" stroke="hsl(var(--accent))" dot={false} strokeWidth={2} isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}

      {m?.outcomes_by_flag && m.outcomes_by_flag.some((r) => r.periods > 0) && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>What followed each flag</CardTitle>
            <CardDescription>Every past forecast is given the flag it would have raised on its day, using only earlier forecasts. If the flags mean something, moves after an escalate should be larger than moves after a hold.</CardDescription>
          </CardHeader>
          <CardContent>
            {strip.length > 0 && (
              <div className="mb-5">
                <div className="flex h-6 overflow-hidden rounded-[2px]" role="img" aria-label="Flag raised at each past decision, oldest on the left">
                  {strip.map((x, i) => <div key={i} title={`${x.d}: ${x.f ? FLAG_NAME[x.f] : ""}`} style={{ flex: 1, background: x.f ? FLAG_BG[x.f] : "transparent" }} />)}
                </div>
                <div className="mt-1 flex justify-between text-xs text-faint num"><span>{strip[0].d.slice(0, 4)}</span><span>{strip[strip.length - 1].d.slice(0, 4)}</span></div>
              </div>
            )}
            <Table>
              <thead><tr><Th>Flag</Th><Th className="text-right">Times raised</Th><Th className="text-right">Followed by {hz.material_move_bp} bp or more</Th><Th className="text-right">Middle move</Th><Th className="text-right">One in four above</Th><Th className="text-right">One in ten above</Th></tr></thead>
              <tbody>
                {m.outcomes_by_flag.map((r) => (
                  <tr key={r.flag}>
                    <Td><Badge tone={r.flag === "HOLD" ? "hold" : r.flag === "REVIEW" ? "review" : "escalate"}>{FLAG_NAME[r.flag]}</Badge></Td>
                    <Td className="text-right num">{r.periods}</Td>
                    <Td className="text-right num">{r.periods ? `${r.large_moves} (${r.large_share_pct}%)` : "n/a"}</Td>
                    <Td className="text-right num">{r.median_bp ?? "n/a"} bp</Td>
                    <Td className="text-right num">{r.p75_bp ?? "n/a"} bp</Td>
                    <Td className="text-right num">{r.p90_bp ?? "n/a"} bp</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </CardContent>
        </Card>
      )}

      {yields.length > 0 && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>The yields behind it</CardTitle>
            <CardDescription>The 10-year Treasury yield, which the forecast is about, and the 2-year yield, which sets the rate regime.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-[240px] w-full">
              <ResponsiveContainer>
                <ComposedChart data={yields} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                  <CartesianGrid vertical={false} stroke="hsl(var(--line))" />
                  <XAxis dataKey="date" tickFormatter={(d: string) => d.slice(0, 4)} minTickGap={48} tick={{ fill: "hsl(var(--faint))", fontSize: 12 }} axisLine={{ stroke: "hsl(var(--line))" }} tickLine={false} />
                  <YAxis tick={{ fill: "hsl(var(--faint))", fontSize: 12 }} axisLine={false} tickLine={false} width={44} unit="%" />
                  <ChartTooltip
                    contentStyle={{ background: "hsl(var(--surface))", border: "1px solid hsl(var(--line))", borderRadius: 6, fontSize: 13, color: "hsl(var(--ink))" }}
                    labelFormatter={(d) => longDate(String(d))}
                    formatter={(v, name) => [`${Number(v).toFixed(2)}%`, name === "ten" ? "10-year yield" : "2-year yield"]}
                  />
                  <Line dataKey="two" stroke="hsl(var(--faint))" dot={false} strokeWidth={1.25} isAnimationActive={false} connectNulls />
                  <Line dataKey="ten" stroke="hsl(var(--ink))" dot={false} strokeWidth={1.75} isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-[0.8125rem] text-soft">Dark line: 10-year. Light line: 2-year.</p>
          </CardContent>
        </Card>
      )}

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Which signals earned a place</CardTitle>
          <CardDescription>
            Each candidate was tested alone. A signal is admitted when it beats the plain guess and still holds after correcting for the number of candidates
            tried (q at most {replay.config.admission.q_max}). &ldquo;Watch&rdquo; means it beat the guess but did not survive that correction.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <thead><tr><Th>Signal</Th><Th>Decision</Th><Th className="text-right">Alone</Th><Th className="text-right">Rising</Th><Th className="text-right">Falling</Th><Th className="text-right">p</Th><Th className="text-right">q</Th><Th className="text-right">If added</Th></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <Td><div className="font-medium">{replay.feature_meta[c.id]?.label ?? c.id}</div><div className="max-w-[34ch] text-[0.8125rem] text-soft">{replay.feature_meta[c.id]?.plain}</div></Td>
                  <Td><Badge tone={STATUS[c.status].tone}>{STATUS[c.status].word}</Badge></Td>
                  <Td className="text-right">{score(c.r2)}</Td>
                  <Td className="text-right">{score(c.r2_rising)}</Td>
                  <Td className="text-right">{score(c.r2_falling)}</Td>
                  <Td className="text-right num">{pValue(c.p)}</Td>
                  <Td className="text-right num">{pValue(c.q)}</Td>
                  <Td className="text-right">{c.gain_if_added === undefined || c.gain_if_added === null ? <span className="text-faint">n/a</span> : score(c.gain_if_added)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <p className="mt-4 text-sm text-soft measure">Scores are the change in forecast error against the plain guess: positive is better. &ldquo;If added&rdquo; is what a rejected signal would do to the admitted set.</p>
        </CardContent>
      </Card>

      {m && m.cutoffs.length > 0 && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>What each alert setting would have caught</CardTitle>
            <CardDescription>
              A large move here means {hz.material_move_bp} bp or more over the {hz.label}. Both that size and the alert line are placeholders for the desk to set.
              A stricter line gives fewer alerts and catches fewer large moves.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <thead><tr><Th>Alert when the forecast is above</Th><Th className="text-right">Alerts</Th><Th className="text-right">Followed by a large move</Th><Th className="text-right">False alerts</Th><Th className="text-right">Large moves caught</Th><Th className="text-right">Rate when quiet</Th></tr></thead>
              <tbody>
                {m.cutoffs.map((r) => (
                  <tr key={r.percentile}>
                    <Td>
                      {r.percentile}% of past forecasts
                      {r.percentile === replay.config.alert.review_percentile && <Badge tone="review" className="ml-2">Review line</Badge>}
                      {r.percentile === replay.config.alert.escalate_percentile && <Badge tone="escalate" className="ml-2">Escalate line</Badge>}
                    </Td>
                    <Td className="text-right num">{r.alerts} of {r.periods}</Td>
                    <Td className="text-right num">{r.hits} ({r.rate_when_flagged_pct ?? "n/a"}%)</Td>
                    <Td className="text-right num">{r.false_alerts}</Td>
                    <Td className="text-right num">{r.hits} of {r.events} ({r.events_caught_pct ?? "n/a"}%)</Td>
                    <Td className="text-right num">{r.rate_when_quiet_pct ?? "n/a"}%</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <p className="mt-4 text-sm text-soft measure">Large moves happened in {m.cutoffs[0].base_rate_pct}% of all periods. Each alert line was set using only forecasts made before that date.</p>
          </CardContent>
        </Card>
      )}

      <Card className="mt-6">
        <CardHeader><CardTitle>What this replay does not show</CardTitle></CardHeader>
        <CardContent>
          <ul className="measure list-disc space-y-1.5 pl-5 text-[0.9375rem] text-soft">
            <li>Direction. No signal we tested could say which way the yield would move.</li>
            <li>Point-in-time inflation data. Inflation figures are today&rsquo;s revised values, lagged to their release date.</li>
            <li>Selection. The candidates were chosen after an earlier exploratory pass, so these scores are likely a little optimistic.</li>
            <li>The future. A signal that worked can stop working. The replay reruns with every update and will demote it.</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
