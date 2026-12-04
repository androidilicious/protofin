import { Button } from "@/components/ui/button";
import type { DeskRecord, Evaluation, Horizon, ReplayOut } from "@/lib/types";
import { bp, signed } from "@/lib/utils";
import { Pause, Play } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";

const FLAG_NAME = { HOLD: "Hold", REVIEW: "Review", ESCALATE: "Escalate" } as const;
const STEP_MS = 3200;

interface Step { name: string; who: "Code" | "Language model" | "Code, no model"; what: string; today: ReactNode }

/** The pipeline as a sequence that plays through, each step showing what it produced in today's record. */
export function Flow({ record, replay, evaluation, horizon }: { record: DeskRecord; replay: ReplayOut; evaluation: Evaluation | null; horizon: Horizon }) {
  const steps = useMemo<Step[]>(() => {
    const fc = record.forecasts[horizon];
    const hz = replay.horizons[horizon];
    const inputs = Object.values(record.inputs);
    const current = inputs.filter((i) => i.status === "ok").length;
    const live = inputs.filter((i) => !i.stored).length;
    const rows = fc?.contributions ?? [];
    const admitted = hz?.candidates.filter((c) => c.status === "admit").length ?? 0;
    const facts = record.brief.facts.length;
    const model = record.brief.model_attempt;
    return [
      { name: "Collect", who: "Code", what: "Pull yields, volatility, inflation and the Fed target from their sources. Licensed data is used on the spot and never saved.",
        today: <>{current} of {inputs.length} inputs are current. {live} are licensed and were used live.</> },
      { name: "Measure", who: "Code", what: "Turn each signal into one number: how far today's reading sits from its own usual level.",
        today: rows.length ? <>{rows.map((c) => `${c.label.split(" (")[0]} ${signed(c.unusual, 2)}`).join(", ")} standard deviations.</> : "No readings for this horizon." },
      { name: "Replay", who: "Code", what: "Rerun every past date as if live. A signal stays only if it beat a plain average guess and that survives a correction for the number of signals tried.",
        today: <>{admitted} of {hz?.candidates.length ?? 0} candidates admitted for the {hz?.label}.{hz?.model?.r2 != null && <> Together their errors were {Math.abs(hz.model.r2).toFixed(1)}% {hz.model.r2 >= 0 ? "smaller" : "larger"} than the plain guess.</>}</> },
      { name: "Forecast", who: "Code", what: "Add each signal's weight times its reading to the average move. The sum is the expected size of the next move.",
        today: fc?.status === "ok" ? <>{fc.baseline_bp.toFixed(1)} {rows.map((c) => `${c.contribution_bp >= 0 ? "+" : "−"} ${Math.abs(c.contribution_bp).toFixed(1)}`).join(" ")} ≈ {bp(fc.forecast_bp)}.</> : "No forecast today." },
      { name: "Flag", who: "Code", what: "Compare the forecast with every earlier forecast. Above the review line it is flagged for review, above the escalate line for escalation.",
        today: fc?.status === "ok" ? <>{FLAG_NAME[fc.flag]}: larger than {fc.percentile}% of past forecasts. Review from {bp(fc.review_cut_bp)}, escalate from {bp(fc.escalate_cut_bp)}.</> : "No flag today." },
      { name: "Pack", who: "Code", what: "Write the numbers as a short list of plain facts, each with an ID. This list is the only thing a language model is ever shown.",
        today: <>{facts} facts, from the flag to the trace.</> },
      { name: "Write", who: "Language model", what: "A writer drafts the brief from the facts and a reviewer argues against it. With the model switched off, a fixed template writes the brief.",
        today: model ? <>The model drafted the brief. {model.passed ? "Its draft passed the checks." : "Its draft failed the checks, so the template was used."}</> : <>The model is off. The brief was written by the template.</> },
      { name: "Check", who: "Code, no model", what: "Reject the text if any number is not in the facts, a sentence cites nothing real, or it names a direction or a trade.",
        today: <>{record.brief.checks.passed ? "Today's brief passed." : "Today's brief was blocked."}{evaluation && <> In the test, {evaluation.checker.caught} of {evaluation.checker.cases} deliberately wrong briefs were caught.</>}</> },
      { name: "Record", who: "Code", what: "Seal the inputs, forecast, brief and code version in a record that carries the hash of the one before it.",
        today: <>Record #{record.chain.sequence}, hash {record.chain.hash.slice(0, 12)}.</> },
    ];
  }, [record, replay, evaluation, horizon]);

  const calm = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(!calm);

  useEffect(() => {
    if (!playing) return;
    const t = window.setTimeout(() => setAt((i) => (i + 1) % steps.length), STEP_MS);
    return () => window.clearTimeout(t);
  }, [playing, at, steps.length]);

  const step = steps[at];
  const tone = step.who === "Language model" ? "border-accent/50 bg-accent/10 text-accent" : "border-line bg-sunken text-soft";

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-soft">Step {at + 1} of {steps.length}. Select a step to stop on it.</p>
        <Button size="sm" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause the walkthrough" : "Play the walkthrough"}>
          {playing ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}{playing ? "Pause" : "Play"}
        </Button>
      </div>

      <ol className="mt-4 grid grid-cols-3 gap-x-1 gap-y-3 sm:grid-cols-9">
        {steps.map((s, i) => {
          const state = i === at ? "now" : i < at ? "done" : "todo";
          return (
            <li key={s.name} className="relative">
              {i > 0 && <span aria-hidden="true" className={`absolute right-1/2 top-[1.0625rem] hidden h-0.5 w-full sm:block ${i <= at ? "bg-ink" : "bg-line"}`} style={{ transition: "background-color 400ms" }} />}
              <button type="button" onClick={() => { setAt(i); setPlaying(false); }} aria-current={state === "now" ? "step" : undefined}
                className="relative z-10 flex w-full flex-col items-center gap-1.5 rounded-md px-1 py-0.5 text-center">
                <span className={`flex h-9 w-9 items-center justify-center rounded-full border-2 text-sm font-semibold num ${
                  state === "now" ? "flow-now border-ink bg-ink text-paper" : state === "done" ? "border-ink bg-surface text-ink" : "border-line bg-surface text-faint"}`}
                  style={{ transition: "background-color 300ms, border-color 300ms, color 300ms" }}>{i + 1}</span>
                <span className={`text-[0.8125rem] leading-tight ${state === "now" ? "font-semibold text-ink" : "text-soft"}`}>{s.name}</span>
              </button>
            </li>
          );
        })}
      </ol>

      <div key={at} className="flow-panel mt-5 rounded-md border border-line bg-surface p-4 sm:p-5" aria-live={playing ? "off" : "polite"}>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display text-xl font-semibold">{at + 1}. {step.name}</h3>
          <span className={`rounded-sm border px-1.5 text-[0.75rem] font-medium leading-5 ${tone}`}>{step.who}</span>
        </div>
        <p className="measure mt-1.5 text-[0.9375rem] text-soft">{step.what}</p>
        <div className="mt-3 border-t border-line/70 pt-3">
          <div className="text-[0.8125rem] text-faint">In today&rsquo;s record</div>
          <p className="measure mt-0.5 font-medium num">{step.today}</p>
        </div>
      </div>
    </div>
  );
}
