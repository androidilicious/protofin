import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { DeskRecord, Horizon, IndexRow, ReplayOut } from "@/lib/types";
import { getJson } from "@/lib/utils";
import { Records } from "@/views/Records";
import { Today } from "@/views/Today";
import { TrackRecord } from "@/views/TrackRecord";
import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

type Data = { record: DeskRecord; replay: ReplayOut; index: IndexRow[] };
type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: Data };

export default function App() {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [horizon, setHorizon] = useState<Horizon>("month");
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));

  useEffect(() => {
    Promise.all([getJson<DeskRecord>("latest.json"), getJson<ReplayOut>("replay.json"), getJson<IndexRow[]>("records/index.json")])
      .then(([record, replay, index]) => {
        setHorizon(record.primary_horizon);
        setLoad({ state: "ready", data: { record, replay, index } });
      })
      .catch((e) => setLoad({ state: "error", message: e instanceof Error ? e.message : String(e) }));
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    try { localStorage.setItem("desk-theme", dark ? "dark" : "light"); } catch { /* private mode */ }
  }, [dark]);

  return (
    <TooltipProvider delayDuration={120}>
      <Tabs defaultValue="today">
        <header className="sticky top-0 z-30 border-b border-line bg-paper/90 backdrop-blur">
          <div className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-x-6 px-5 sm:px-8">
            <a href="../index.html" className="py-3 font-display text-lg font-semibold tracking-[-0.01em]">Protofin <span className="font-normal text-soft">desk</span></a>
            <TabsList aria-label="Views">
              <TabsTrigger value="today">Today</TabsTrigger>
              <TabsTrigger value="track">Track record</TabsTrigger>
              <TabsTrigger value="records">Records</TabsTrigger>
            </TabsList>
            <div className="ml-auto flex items-center gap-2 py-2">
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

        <main className="mx-auto max-w-[1180px] px-5 sm:px-8">
          {load.state === "loading" && <p className="py-24 text-soft" role="status">Loading the latest record.</p>}
          {load.state === "error" && (
            <div className="py-24">
              <h1 className="font-display text-3xl font-semibold">The desk data could not be loaded.</h1>
              <p className="measure mt-3 text-soft">The weekday job writes it after the US market close. If it has not run yet, or its last run failed, there is nothing to show. Reload the page later, or check the latest run of the &ldquo;Build signals&rdquo; workflow.</p>
              <p className="mt-3 text-sm text-faint">Detail: {load.message}</p>
            </div>
          )}
          {load.state === "ready" && (
            <>
              <TabsContent value="today"><Today record={load.data.record} replay={load.data.replay} horizon={horizon} /></TabsContent>
              <TabsContent value="track"><TrackRecord replay={load.data.replay} horizon={horizon} /></TabsContent>
              <TabsContent value="records"><Records index={load.data.index} /></TabsContent>
            </>
          )}
        </main>

        <footer className="border-t border-line">
          <div className="mx-auto max-w-[1180px] px-5 py-8 text-sm text-soft sm:px-8">
            <p className="measure">
              This page forecasts how large the next move in the 10-year Treasury yield could be. It does not forecast direction and it is not
              investment advice. The alert lines and the size that counts as a large move are placeholders for the desk to set.
              A research prototype from the Duke MIDS capstone with the BNY CIO office.
            </p>
          </div>
        </footer>
      </Tabs>
    </TooltipProvider>
  );
}
