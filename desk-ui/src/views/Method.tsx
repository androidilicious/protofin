import { PageHead } from "@/components/Stat";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { DeskRecord, ReplayOut } from "@/lib/types";

const STEPS = [
  ["Collect", "Each weekday after the US close, the job pulls Treasury yields, bond and stock volatility, inflation and the Fed target from their sources. Licensed data is used on the spot and never saved."],
  ["Measure", "Every signal is turned into one number: how far today's reading sits from its own usual level, using only data that was public on that date."],
  ["Replay", "The model is rerun over every past date as if it were live. A signal stays only if it beat a plain average guess and still holds after correcting for how many signals were tried."],
  ["Forecast", "The admitted signals are combined into the expected size of the next move. Each signal's share of the forecast is shown so the sum can be checked by hand."],
  ["Flag", "The forecast is compared with every earlier forecast. Above the review line it is flagged for review, above the escalate line for escalation. Both lines belong to the desk."],
  ["Explain", "A short brief states the size, the reasons, the counterpoint and the confidence. A checker rejects it if any number is not in the record or if it names a direction or a trade."],
  ["Record", "The inputs, the forecast, the brief and the code version are sealed in a record that carries the hash of the one before it, so a later edit would show."],
] as const;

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

export function Method({ record, replay }: { record: DeskRecord; replay: ReplayOut }) {
  return (
    <div className="pb-16">
      <PageHead
        title="How the alert is made, and what it cannot tell you."
        lead="It forecasts how large the next move in the 10-year Treasury yield is likely to be. It does not forecast direction, because nothing we tested could."
      />
      <div className="mt-8 grid gap-6 xl:grid-cols-12">
        <Card className="xl:col-span-7">
          <CardHeader><CardTitle>From data to record</CardTitle></CardHeader>
          <CardContent>
            <ol className="space-y-4">
              {STEPS.map(([name, text], i) => (
                <li key={name} className="grid grid-cols-[2rem_1fr] gap-x-3">
                  <span className="font-display text-xl font-semibold text-faint num">{i + 1}</span>
                  <div><div className="font-semibold">{name}</div><p className="text-[0.9375rem] text-soft">{text}</p></div>
                </li>
              ))}
            </ol>
          </CardContent>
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
