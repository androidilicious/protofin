import { Slider } from "@/components/Slider";
import { PageHead, Stat } from "@/components/Stat";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Td, Th } from "@/components/ui/table";
import { PERIODS_PER_YEAR, alertStats, flagPath } from "@/lib/stats";
import type { Horizon, ReplayOut } from "@/lib/types";
import { useEffect, useMemo, useState } from "react";

export function Settings({ replay, horizon }: { replay: ReplayOut; horizon: Horizon }) {
  const hz = replay.horizons[horizon];
  const cfg = replay.config.alert;
  const [review, setReview] = useState(cfg.review_percentile);
  const [escalate, setEscalate] = useState(cfg.escalate_percentile);
  const [material, setMaterial] = useState(hz?.material_move_bp ?? 30);
  const [copied, setCopied] = useState(false);
  useEffect(() => setMaterial(hz?.material_move_bp ?? 30), [hz?.material_move_bp]);

  const series = hz?.series;
  const calc = useMemo(() => {
    if (!series) return null;
    const flags = flagPath(series.forecast_bp, review, escalate);
    const count = (f: string) => flags.filter((x, i) => x === f && series.actual_bp[i] !== null).length;
    return {
      review: alertStats(series.forecast_bp, series.actual_bp, review, material),
      escalate: alertStats(series.forecast_bp, series.actual_bp, escalate, material),
      current: alertStats(series.forecast_bp, series.actual_bp, cfg.review_percentile, hz!.material_move_bp),
      hold: count("HOLD"), rev: count("REVIEW"), esc: count("ESCALATE"),
    };
  }, [series, review, escalate, material, cfg.review_percentile, hz]);

  if (!hz || !series || !calc) return <div className="pb-16"><PageHead title="No replay for this horizon yet." /></div>;

  const perYear = (alerts: number, periods: number) => (periods ? (alerts / periods) * PERIODS_PER_YEAR[horizon] : 0);
  const changed = review !== cfg.review_percentile || escalate !== cfg.escalate_percentile || material !== hz.material_move_bp;
  const snippet = JSON.stringify({ alert: { review_percentile: review, escalate_percentile: escalate }, horizons: { [horizon]: { material_bp: material } } }, null, 2);
  const lines = [
    { name: "Review or higher", pct: review, s: calc.review },
    { name: "Escalate", pct: escalate, s: calc.escalate },
  ];
  const maxMaterial = horizon === "month" ? 80 : 40;

  return (
    <div className="pb-16">
      <PageHead
        title={<>With these lines the desk would see about <span className="whitespace-nowrap num">{perYear(calc.review.alerts, calc.review.periods).toFixed(0)} alerts a year</span> and catch {calc.review.caughtPct ?? 0}% of large moves.</>}
        lead={<>The alert lines are the desk&rsquo;s to choose. Move them and see what the past {calc.review.periods} decisions over the {hz.label} would have looked like. Every line is set using only forecasts made before each date.</>}
      />

      <div className="mt-8 grid gap-6 xl:grid-cols-12">
        <Card className="xl:col-span-5">
          <CardHeader>
            <CardTitle>Try different settings</CardTitle>
            <CardDescription>These sliders change this page only. The live settings sit in the repository&rsquo;s desk configuration.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <Slider id="set-review" label="Review line" value={review} min={50} max={95} step={1}
              onChange={(v) => { setReview(v); if (v >= escalate) setEscalate(Math.min(99, v + 1)); }}
              display={<>above {review}% of past forecasts</>} note={<>Live setting: {cfg.review_percentile}%.</>} />
            <Slider id="set-escalate" label="Escalate line" value={escalate} min={51} max={99} step={1}
              onChange={(v) => { setEscalate(v); if (v <= review) setReview(Math.max(50, v - 1)); }}
              display={<>above {escalate}% of past forecasts</>} note={<>Live setting: {cfg.escalate_percentile}%.</>} />
            <Slider id="set-material" label="What counts as a large move" value={material} min={5} max={maxMaterial} step={1}
              onChange={setMaterial} display={<>{material} bp or more</>} note={<>Live setting: {hz.material_move_bp} bp over the {hz.label}.</>} />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={!changed} onClick={() => { setReview(cfg.review_percentile); setEscalate(cfg.escalate_percentile); setMaterial(hz.material_move_bp); }}>Back to live settings</Button>
              <Button size="sm" onClick={() => { navigator.clipboard?.writeText(snippet).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); }).catch(() => undefined); }}>
                {copied ? "Copied" : "Copy these settings"}
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-md bg-sunken px-3 py-2 text-[0.8125rem] leading-snug num">{snippet}</pre>
          </CardContent>
        </Card>

        <div className="space-y-6 xl:col-span-7">
          <div className="grid gap-6 sm:grid-cols-3">
            <Stat title="Large moves caught" value={<>{calc.review.caughtPct ?? "n/a"}%</>} note={<>{calc.review.hits} of {calc.review.events}. Live settings: {calc.current.caughtPct ?? "n/a"}%.</>} />
            <Stat title="False alerts" value={<>{calc.review.falseAlerts}</>} note={<>of {calc.review.alerts} alerts were not followed by a large move.</>} />
            <Stat title="When quiet" value={<>{calc.review.rateQuietPct ?? "n/a"}%</>} note={<>of periods with no alert still saw a large move. Across all periods: {calc.review.baseRatePct ?? "n/a"}%.</>} />
          </div>
          <Card>
            <CardHeader>
              <CardTitle>What each line would have caught</CardTitle>
              <CardDescription>A large move is {material} bp or more over the {hz.label}.</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <thead><tr><Th>Line</Th><Th className="text-right">Alerts</Th><Th className="text-right">A year</Th><Th className="text-right">Followed by a large move</Th><Th className="text-right">Large moves caught</Th></tr></thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.name}>
                      <Td><div className="font-medium">{l.name}</div><div className="text-[0.8125rem] text-soft">Forecast above {l.pct}% of earlier forecasts</div></Td>
                      <Td className="text-right num">{l.s.alerts} of {l.s.periods}</Td>
                      <Td className="text-right num">{perYear(l.s.alerts, l.s.periods).toFixed(1)}</Td>
                      <Td className="text-right num">{l.s.hits} ({l.s.rateFlaggedPct ?? "n/a"}%)</Td>
                      <Td className="text-right num">{l.s.hits} of {l.s.events} ({l.s.caughtPct ?? "n/a"}%)</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <div className="mt-5">
                <div className="text-sm text-soft">How the past {calc.review.periods} decisions would have been flagged</div>
                <div className="mt-2 flex h-3 overflow-hidden rounded-[2px]">
                  <div className="bg-hold/50" style={{ flex: calc.hold }} /><div className="bg-review" style={{ flex: calc.rev }} /><div className="bg-escalate" style={{ flex: calc.esc }} />
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-5 text-[0.8125rem] text-soft num">
                  <span>Hold {calc.hold}</span><span>Review {calc.rev}</span><span>Escalate {calc.esc}</span>
                </div>
              </div>
              <p className="measure mt-4 text-sm text-soft">A lower line catches more large moves and sends more false alerts. There is no setting that is right for every desk: it depends on what a missed move costs against what a wasted review costs.</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
