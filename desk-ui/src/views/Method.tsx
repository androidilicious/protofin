import { PageHead } from "@/components/Stat";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Flow } from "@/components/Flow";
import type { DeskRecord, Evaluation, Horizon, Qa, ReplayOut } from "@/lib/types";
import { useState } from "react";

const TERMS = [
  ["Basis point (bp)", "One hundredth of a percentage point. A yield going from 4.00% to 4.25% is a 25 bp move."],
  ["Size of the move", "How far the 10-year Treasury yield ends from where it started, ignoring whether it went up or down."],
  ["Plain average guess", "Forecasting that the next move will be the same size as the average past move. The model has to beat this to be worth anything."],
  ["Standard deviation", "A yardstick for how unusual a reading is. Within one is ordinary. Beyond two happens roughly one day in twenty."],
  ["Rate regime", "Whether the 2-year yield is higher or lower than six months ago. The model has worked better when rates were rising."],
  ["Review and escalate lines", "The forecast sizes that raise a flag, set as a share of all earlier forecasts. Placeholders until the desk chooses them."],
  ["Large move", "The size the desk says it cares about. It is used only to count hits and false alerts, not to make the forecast."],
  ["Duration and DV01", "Duration is how sensitive a bond book is to rates. DV01 is the dollar change for a one basis point move."],
  ["Hash chain", "Each record stores a fingerprint of its content and of the record before. Change any old record and every fingerprint after it stops matching."],
] as const;

function Prompts({ qa }: { qa: Qa }) {
  const prompts = qa.prompts ?? [];
  const [open, setOpen] = useState(0);
  if (prompts.length === 0) return null;
  const p = prompts[open];
  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle>The prompts, word for word</CardTitle>
        <p className="measure text-sm text-soft">
          These are the exact instructions each language-model part receives, read from the pipeline&rsquo;s own code on every run.
          {qa.model_on ? " The model is switched on." : " The model is switched off today, so fixed rules wrote the brief and the answers. The prompts are what it will be given when it is on."}
        </p>
      </CardHeader>
      <CardContent>
        <div role="tablist" aria-label="Prompts" className="flex flex-wrap gap-2">
          {prompts.map((x, i) => (
            <button key={x.part} role="tab" type="button" aria-selected={i === open} onClick={() => setOpen(i)}
              className={`h-8 rounded-md border px-3 text-[0.8125rem] font-medium ${i === open ? "border-ink bg-ink text-paper" : "border-line bg-surface text-soft hover:text-ink"}`}>{x.part}</button>
          ))}
        </div>
        <dl className="mt-4 grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
          <div><dt className="text-soft">When it runs</dt><dd>{p.when}</dd></div>
          <div><dt className="text-soft">What it is given besides this prompt</dt><dd>{p.receives}</dd></div>
        </dl>
        <pre className="mt-4 max-h-[26rem] overflow-auto whitespace-pre-wrap rounded-md bg-sunken px-4 py-3 text-[0.8125rem] leading-relaxed">{p.text}</pre>
        <p className="measure mt-3 text-sm text-soft">Whatever the model writes back goes through the checker before anyone sees it. The fact list it is given is on the &ldquo;Ask the record&rdquo; page.</p>
      </CardContent>
    </Card>
  );
}

export function Method({ record, replay, qa, evaluation, horizon }: { record: DeskRecord; replay: ReplayOut; qa: Qa | null; evaluation: Evaluation | null; horizon: Horizon }) {
  return (
    <div className="pb-16">
      <PageHead
        title="How the alert is made, and what it cannot tell you."
        lead="It forecasts how large the next move in the 10-year Treasury yield is likely to be. It does not forecast direction, because nothing we tested could."
      />
      <div className="mt-8 grid gap-6 xl:grid-cols-12">
        <Card className="xl:col-span-7">
          <CardHeader><CardTitle>From data to record, step by step</CardTitle></CardHeader>
          <CardContent><Flow record={record} replay={replay} evaluation={evaluation} horizon={horizon} /></CardContent>
        </Card>
        <div className="space-y-6 xl:col-span-5">
          <Card>
            <CardHeader><CardTitle>What it cannot tell you</CardTitle></CardHeader>
            <CardContent>
              <ul className="list-disc space-y-1.5 pl-5 text-[0.9375rem] text-soft">
                <li>Which way yields will move.</li>
                <li>What to buy or sell. It is decision support, not advice.</li>
                <li>That the past will repeat. A signal that worked can stop working, and the replay will demote it.</li>
                <li>How good it really is. The candidates were picked after an earlier pass over the same history, so the scores are likely a little flattering.</li>
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>This version</CardTitle></CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1.5 text-sm">
                <dt className="text-soft">Model</dt><dd>{record.model.version}, {record.model.kind}</dd>
                <dt className="text-soft">Code commit</dt><dd className="num">{record.model.commit}</dd>
                <dt className="text-soft">History from</dt><dd className="num">{replay.config.start}</dd>
                <dt className="text-soft">Review line</dt><dd className="num">{replay.config.alert.review_percentile}% of past forecasts</dd>
                <dt className="text-soft">Escalate line</dt><dd className="num">{replay.config.alert.escalate_percentile}% of past forecasts</dd>
                <dt className="text-soft">Admission</dt><dd className="num">q at most {replay.config.admission.q_max}</dd>
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>
      {qa && <Prompts qa={qa} />}
      <Card className="mt-6">
        <CardHeader><CardTitle>Terms used on this site</CardTitle></CardHeader>
        <CardContent>
          <dl className="grid gap-x-10 gap-y-4 md:grid-cols-2 xl:grid-cols-3">
            {TERMS.map(([term, text]) => (
              <div key={term}><dt className="font-semibold">{term}</dt><dd className="text-[0.9375rem] text-soft">{text}</dd></div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
