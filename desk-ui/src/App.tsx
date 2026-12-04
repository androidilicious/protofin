import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { type View, useView } from "@/lib/route";
import type { DeskRecord, Evaluation as Eval, Horizon, IndexRow, Market, Monitor, Qa, ReplayOut } from "@/lib/types";
import { getJson, longDate } from "@/lib/utils";
import { Ask } from "@/views/Ask";
import { Evaluation } from "@/views/Evaluation";
import { Impact } from "@/views/Impact";
import { Method } from "@/views/Method";
import { FLAG_NAME, FLAG_TONE, Overview } from "@/views/Overview";
import { Records } from "@/views/Records";
import { Scenarios } from "@/views/Scenarios";
import { Settings } from "@/views/Settings";
import { Signals } from "@/views/Signals";
import { TrackRecord } from "@/views/TrackRecord";
import { Badge } from "@/components/ui/badge";
import { Activity, BadgeCheck, BookOpen, MessageCircleQuestion, Briefcase, FileCheck2, Gauge, History, Moon, SlidersHorizontal, Sun, Waypoints } from "lucide-react";
import { useEffect, useState } from "react";

type Data = { record: DeskRecord; replay: ReplayOut; index: IndexRow[]; monitor: Monitor | null; market: Market | null; qa: Qa | null; evaluation: Eval | null };
type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: Data };

const NAV: { group: string; items: { view: View; name: string; icon: typeof Gauge }[] }[] = [
  { group: "Today", items: [
    { view: "overview", name: "Overview", icon: Gauge },
    { view: "ask", name: "Ask the record", icon: MessageCircleQuestion },
    { view: "signals", name: "Signals", icon: Activity },
    { view: "scenarios", name: "What-if", icon: Waypoints },
    { view: "impact", name: "Portfolio impact", icon: Briefcase },
  ] },
  { group: "Evidence", items: [
    { view: "track", name: "Track record", icon: History },
    { view: "evaluation", name: "Evaluation", icon: BadgeCheck },
    { view: "settings", name: "Alert settings", icon: SlidersHorizontal },
    { view: "records", name: "Records", icon: FileCheck2 },
    { view: "method", name: "Method", icon: BookOpen },
  ] },
];

export default function App() {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [horizon, setHorizon] = useState<Horizon>("month");
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const [view, go] = useView();

  useEffect(() => {
    const optional = <T,>(file: string) => getJson<T>(file).catch(() => null);
    Promise.all([getJson<DeskRecord>("latest.json"), getJson<ReplayOut>("replay.json"), getJson<IndexRow[]>("records/index.json"), optional<Monitor>("monitor.json"), optional<Market>("market.json"), optional<Qa>("qa.json"), optional<Eval>("eval.json")])
      .then(([record, replay, index, monitor, market, qa, evaluation]) => {
        setHorizon(record.primary_horizon);
        setLoad({ state: "ready", data: { record, replay, index, monitor, market, qa, evaluation } });
      })
      .catch((e) => setLoad({ state: "error", message: e instanceof Error ? e.message : String(e) }));
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    try { localStorage.setItem("desk-theme", dark ? "dark" : "light"); } catch { /* private mode */ }
  }, [dark]);

  const data = load.state === "ready" ? load.data : null;
  const fc = data?.record.forecasts[horizon];

  return (
    <TooltipProvider delayDuration={120}>
      <div className="lg:grid lg:min-h-screen lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="border-b border-line bg-surface lg:sticky lg:top-0 lg:h-screen lg:border-b-0 lg:border-r">
          <div className="flex h-full flex-col">
            <a href="../index.html" className="block px-5 pb-1 pt-4 font-display text-xl font-semibold tracking-[-0.01em] lg:pt-6">
              Protofin <span className="font-normal text-soft">desk</span>
            </a>
            <p className="hidden px-5 text-[0.8125rem] text-soft lg:block">10-year Treasury move alert</p>
            <nav aria-label="Views" className="flex gap-1 overflow-x-auto px-3 py-2 lg:mt-5 lg:block lg:space-y-5 lg:overflow-visible lg:py-0">
              {NAV.map((g) => (
                <div key={g.group} className="flex gap-1 lg:block">
                  <div className="hidden px-2 pb-1 text-[0.8125rem] text-faint lg:block">{g.group}</div>
                  {g.items.map(({ view: v, name, icon: Icon }) => (
                    <a key={v} href={`#/${v}`} aria-current={view === v ? "page" : undefined}
                      className={`flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-md px-2.5 py-2 text-[0.9375rem] ${view === v ? "bg-ink font-medium text-paper" : "text-soft hover:bg-sunken hover:text-ink"}`}>
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{name}
                    </a>
                  ))}
                </div>
              ))}
            </nav>
            {data && fc?.status === "ok" && (
              <div className="mt-auto hidden border-t border-line px-5 py-4 text-sm lg:block">
                <div className="text-soft">Latest record</div>
                <div className="mt-1 flex items-center gap-2"><Badge tone={FLAG_TONE[fc.flag]}>{FLAG_NAME[fc.flag]}</Badge><span className="num font-medium">{fc.forecast_bp.toFixed(1)} bp</span></div>
                <div className="mt-1 text-[0.8125rem] text-faint">Data through {longDate(data.record.as_of)}</div>
              </div>
            )}
          </div>
        </aside>

        <div className="min-w-0">
          <header className="sticky top-0 z-30 border-b border-line bg-paper/90 backdrop-blur print:hidden">
            <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2 sm:px-8">
              {data && <span className="text-sm text-soft">10-year yield <span className="num font-medium text-ink">{data.record.target.latest_percent.toFixed(2)}%</span></span>}
              <div className="ml-auto flex items-center gap-2">
                <div role="group" aria-label="Forecast horizon" className="flex rounded-md border border-line bg-surface p-0.5">
                  {(["month", "week"] as Horizon[]).map((h) => (
                    <button key={h} type="button" aria-pressed={horizon === h} onClick={() => setHorizon(h)}
                      className={`h-8 rounded-[4px] px-3 text-[0.8125rem] font-medium ${horizon === h ? "bg-ink text-paper" : "text-soft hover:text-ink"}`}>
                      {h === "month" ? "Next month" : "Next five days"}
                    </button>
                  ))}
                </div>
                <Button variant="ghost" size="icon" onClick={() => setDark((d) => !d)} aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}>
                  {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </Button>
              </div>
            </div>
          </header>

          <main className="mx-auto max-w-[1240px] px-5 sm:px-8">
            {load.state === "loading" && <p className="py-24 text-soft" role="status">Loading the latest record.</p>}
            {load.state === "error" && (
              <div className="py-24">
                <h1 className="font-display text-3xl font-semibold">The desk data could not be loaded.</h1>
                <p className="measure mt-3 text-soft">The weekday job writes it after the US market close. If it has not run yet, or its last run failed, there is nothing to show. Reload the page later, or check the latest run of the &ldquo;Build signals&rdquo; workflow.</p>
                <p className="mt-3 text-sm text-faint">Detail: {load.message}</p>
              </div>
            )}
            {data && (
              <>
                {view === "overview" && <Overview record={data.record} replay={data.replay} horizon={horizon} go={go} />}
                {view === "signals" && (data.monitor
                  ? <Signals record={data.record} monitor={data.monitor} horizon={horizon} />
                  : <p className="py-24 text-soft">The signal monitor has not been written yet. It appears after the next weekday run.</p>)}
                {view === "ask" && (data.qa
                  ? <Ask record={data.record} qa={data.qa} />
                  : <p className="py-24 text-soft">The question file has not been written yet. It appears after the next weekday run.</p>)}
                {view === "evaluation" && (data.evaluation
                  ? <Evaluation evaluation={data.evaluation} replay={data.replay} horizon={horizon} />
                  : <p className="py-24 text-soft">The evaluation has not been written yet. It appears after the next weekday run.</p>)}
                {view === "scenarios" && <Scenarios record={data.record} replay={data.replay} horizon={horizon} />}
                {view === "impact" && <Impact record={data.record} horizon={horizon} />}
                {view === "track" && <TrackRecord replay={data.replay} market={data.market} horizon={horizon} />}
                {view === "settings" && <Settings replay={data.replay} horizon={horizon} />}
                {view === "records" && <Records index={data.index} />}
                {view === "method" && <Method record={data.record} replay={data.replay} qa={data.qa} evaluation={data.evaluation} horizon={horizon} />}
              </>
            )}
          </main>

          <footer className="border-t border-line">
            <div className="mx-auto max-w-[1240px] px-5 py-8 text-sm text-soft sm:px-8">
              <p className="measure">
                This tool forecasts how large the next move in the 10-year Treasury yield could be. It does not forecast direction and it is not
                investment advice. The alert lines and the size that counts as a large move are placeholders for the desk to set.
                A research prototype from the Duke MIDS capstone with the BNY CIO office.
              </p>
            </div>
          </footer>
        </div>
      </div>
    </TooltipProvider>
  );
}
