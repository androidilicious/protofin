import { PageHead } from "@/components/Stat";
import { Sparkline, UnusualGauge } from "@/components/Sparkline";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { Candidate, DeskRecord, Horizon, Monitor } from "@/lib/types";
import { signed } from "@/lib/utils";

const STATUS: Record<Candidate["status"], { tone: "good" | "review" | "neutral" | "escalate"; word: string }> = {
  admit: { tone: "good", word: "In the model" },
  watch: { tone: "review", word: "Watch" },
  reject: { tone: "neutral", word: "Rejected" },
  unavailable: { tone: "escalate", word: "No data" },
};

function describe(z: number) {
  const size = Math.abs(z);
  if (size < 0.25) return "At its usual level";
  const word = size < 1 ? "A little" : size < 2 ? "Clearly" : "Far";
  return `${word} ${z > 0 ? "above" : "below"} its usual level`;
}

export function Signals({ record, monitor, horizon }: { record: DeskRecord; monitor: Monitor; horizon: Horizon }) {
  const fc = record.forecasts[horizon];
  const inModel = new Map((fc?.contributions ?? []).map((c) => [c.id, c]));
  const order = { admit: 0, watch: 1, reject: 2, unavailable: 3 } as const;
  const rows = [...monitor.signals].sort((a, b) => order[a.status[horizon]] - order[b.status[horizon]] || Math.abs(b.unusual ?? 0) - Math.abs(a.unusual ?? 0));
  const admitted = rows.filter((r) => r.status[horizon] === "admit").length;

  return (
    <div className="pb-16">
      <PageHead
        title={<>{admitted} of {rows.length} candidate signals are in the model for the {fc?.label ?? "selected horizon"}.</>}
        lead="Every candidate is tracked, including the ones the replay rejected, so you can see what is unusual today and whether it has ever mattered. A signal can be far from normal and still tell you nothing."
      />
      <div className="mt-8 space-y-4">
        {rows.map((s) => {
          const c = inModel.get(s.id);
          const st = STATUS[s.status[horizon]];
          const delta = s.unusual !== null && s.unusual_month_ago !== null ? s.unusual - s.unusual_month_ago : null;
          return (
            <Card key={s.id}>
              <CardContent className="grid gap-x-8 gap-y-4 pt-5 sm:pt-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,0.9fr)]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-xl font-semibold leading-tight">{s.label}</h2>
                    <Badge tone={st.tone}>{st.word}</Badge>
                  </div>
                  <p className="mt-1.5 text-sm text-soft">{s.plain}</p>
                  <p className="mt-2 text-[0.8125rem] text-faint">
                    {s.restricted ? "Licensed source: used live, raw readings and history are not published. " : ""}
                    {s.last_date ? `Last reading ${s.last_date}.` : "No reading available."}
                  </p>
                </div>

                <div>
                  <div className="text-sm text-soft">How unusual today</div>
                  {s.unusual === null ? (
                    <p className="mt-1 text-faint">No reading today.</p>
                  ) : (
                    <>
                      <div className="mt-1 font-medium">{describe(s.unusual)} <span className="font-normal text-soft num">({signed(s.unusual, 2)} standard deviations)</span></div>
                      <UnusualGauge now={s.unusual} before={s.unusual_month_ago} />
                      <div className="flex justify-between text-xs text-faint num"><span>−3</span><span>usual</span><span>+3</span></div>
                      <p className="mt-1.5 text-[0.8125rem] text-soft">
                        Higher than {s.percentile}% of its own history.
                        {delta !== null && Math.abs(delta) >= 0.1 && <> {delta > 0 ? "Up" : "Down"} {Math.abs(delta).toFixed(2)} from a month ago (hollow dot).</>}
                      </p>
                    </>
                  )}
                </div>

                <div>
                  <div className="text-sm text-soft">Effect on today&rsquo;s forecast</div>
                  {c ? (
                    <div className="mt-1 font-medium num">{signed(c.contribution_bp)} bp <span className="font-normal text-soft">at {signed(c.weight_bp_per_unit, 2)} bp per standard deviation</span></div>
                  ) : (
                    <div className="mt-1 text-soft">None. It is not in the model{s.status[horizon] === "watch" ? " yet" : ""}.</div>
                  )}
                  <div className="mt-3 text-sm text-soft">History since 2008</div>
                  {s.history ? <Sparkline values={s.history.unusual} className="mt-1 h-10 w-full" /> : <p className="mt-1 text-[0.8125rem] text-faint">{s.restricted ? "Not shown: source licence." : "No history."}</p>}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
      <p className="measure mt-6 text-sm text-soft">{monitor.note} The model measures each signal against the history it was trained on, so its figures can differ slightly from the ones here.</p>
    </div>
  );
}
