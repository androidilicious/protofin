import { MoveRuler } from "@/components/MoveRuler";
import { Slider } from "@/components/Slider";
import { PageHead } from "@/components/Stat";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { DeskRecord, Flag, Forecast, Horizon, ReplayOut } from "@/lib/types";
import { bp, signed } from "@/lib/utils";
import { useEffect, useMemo, useState } from "react";
import { FLAG_NAME, FLAG_TONE } from "./Overview";

function level(z: number) {
  const size = Math.abs(z);
  if (size < 0.25) return "usual level";
  return `${size.toFixed(2)} standard deviations ${z > 0 ? "above" : "below"} usual`;
}

export function Scenarios({ record, replay, horizon }: { record: DeskRecord; replay: ReplayOut; horizon: Horizon }) {
  const fc = record.forecasts[horizon];
  const base = useMemo(() => Object.fromEntries((fc?.contributions ?? []).map((c) => [c.id, c.unusual])), [fc]);
  const [z, setZ] = useState<Record<string, number>>(base);
  useEffect(() => setZ(base), [base]);

  if (!fc || fc.status !== "ok" || fc.contributions.length === 0) {
    return <div className="pb-16"><PageHead title="No model to test for this horizon." lead="A what-if needs at least one admitted signal. Switch horizon, or come back after the next run." /></div>;
  }

  const rows = fc.contributions.map((c) => ({ c, now: z[c.id] ?? c.unusual, add: c.weight_bp_per_unit * (z[c.id] ?? c.unusual) }));
  // Start from the record's own forecast and apply only the shifts, so an untouched scenario equals the record exactly.
  const total = Math.max(0, fc.forecast_bp + rows.reduce((s, r) => s + r.c.weight_bp_per_unit * (r.now - r.c.unusual), 0));
  const flag: Flag = fc.escalate_cut_bp !== null && total >= fc.escalate_cut_bp ? "ESCALATE" : fc.review_cut_bp !== null && total >= fc.review_cut_bp ? "REVIEW" : "HOLD";
  const scenario: Forecast = { ...fc, forecast_bp: Math.round(total * 10) / 10, flag };
  const past = replay.horizons[horizon]?.series?.forecast_bp ?? [];
  const changed = rows.some((r) => Math.abs(r.now - r.c.unusual) > 0.005);
  const delta = total - fc.forecast_bp;
  const all = (v: number) => Object.fromEntries(fc.contributions.map((c) => [c.id, v]));
  const presets: { name: string; set: Record<string, number> }[] = [
    { name: "Today", set: base },
    { name: "Everything at its usual level", set: all(0) },
    { name: "Calm: all one below usual", set: all(-1) },
    { name: "Tense: all one above usual", set: all(1) },
    { name: "Stress: all two above usual", set: all(2) },
  ];

  return (
    <div className="pb-16">
      <PageHead
        title={<>If the signals moved, the forecast would be <span className="whitespace-nowrap num">{bp(scenario.forecast_bp)}</span>.</>}
        lead={<>Drag a signal to a different reading and the model recomputes the expected move over the {fc.label} with the same weights as today&rsquo;s record. Nothing here is saved.</>}
      />
      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-soft">
        <Badge tone={FLAG_TONE[flag]} className="px-2.5 py-1 text-[0.8125rem] font-semibold">{FLAG_NAME[flag]}</Badge>
        <span>{changed ? <>{signed(delta)} bp against today&rsquo;s {bp(fc.forecast_bp)}{flag !== fc.flag && <>. The flag would change from {FLAG_NAME[fc.flag]}</>}.</> : "Matches today's record."}</span>
      </div>
      <MoveRuler forecast={scenario} past={past} markerLabel={changed ? "Scenario" : "Today"} />

      <div className="mt-8 grid gap-6 xl:grid-cols-12">
        <Card className="xl:col-span-7">
          <CardHeader>
            <CardTitle>Signal readings</CardTitle>
            <CardDescription>Each reading is measured in standard deviations from that signal&rsquo;s usual level. Zero is usual.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-wrap gap-2">
              {presets.map((p) => <Button key={p.name} size="sm" onClick={() => setZ(p.set)}>{p.name}</Button>)}
            </div>
            {rows.map(({ c, now, add }) => (
              <Slider key={c.id} id={`z-${c.id}`} label={c.label} value={now} min={-3} max={3} step={0.05}
                onChange={(v) => setZ((s) => ({ ...s, [c.id]: v }))}
                display={<>{signed(now, 2)} <span className="text-soft">({signed(add)} bp)</span></>}
                note={<>Today: {level(c.unusual)}. One standard deviation {c.weight_bp_per_unit >= 0 ? "adds" : "removes"} {Math.abs(c.weight_bp_per_unit).toFixed(2)} bp.</>} />
            ))}
          </CardContent>
        </Card>

        <div className="space-y-6 xl:col-span-5">
          <Card>
            <CardHeader><CardTitle>How the scenario adds up</CardTitle></CardHeader>
            <CardContent>
              <dl className="divide-y divide-line/70 text-sm">
                <div className="flex justify-between py-2"><dt>Average move</dt><dd className="num">{bp(fc.baseline_bp)}</dd></div>
                {rows.map(({ c, add }) => (
                  <div key={c.id} className="flex justify-between gap-4 py-2"><dt className="min-w-0">{c.label}</dt><dd className="shrink-0 num">{signed(add)} bp</dd></div>
                ))}
                <div className="flex justify-between py-2 font-semibold"><dt>Scenario forecast</dt><dd className="num">{bp(scenario.forecast_bp)}</dd></div>
              </dl>
              <p className="mt-3 text-sm text-soft">Review line {bp(fc.review_cut_bp)}. Escalate line {bp(fc.escalate_cut_bp)}.</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Read this with care</CardTitle></CardHeader>
            <CardContent>
              <ul className="list-disc space-y-1.5 pl-5 text-[0.9375rem] text-soft">
                <li>The model is a straight-line rule. Far from past readings it has no evidence behind it.</li>
                <li>In practice the signals move together. Shifting one alone is a thought exercise, not a likely day.</li>
                <li>A scenario says how large a move the model would expect, never which way.</li>
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
