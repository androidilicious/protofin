import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Td, Th } from "@/components/ui/table";
import { verifyChain } from "@/lib/canonical.js";
import type { IndexRow } from "@/lib/types";
import { DATA_BASE, bp, dateTime, getJson } from "@/lib/utils";
import { CheckCircle2, ShieldAlert } from "lucide-react";
import { useState } from "react";

const TONE = { HOLD: "hold", REVIEW: "review", ESCALATE: "escalate" } as const;
type Check = { state: "idle" } | { state: "running" } | { state: "done"; problems: { id: string; problem: string }[] } | { state: "error"; message: string };

export function Records({ index }: { index: IndexRow[] }) {
  const [check, setCheck] = useState<Check>({ state: "idle" });
  const rows = [...index].reverse();

  async function run() {
    setCheck({ state: "running" });
    try {
      if (!window.crypto?.subtle) throw new Error("This browser cannot compute hashes on an insecure page.");
      const problems = await verifyChain(index, (file) => getJson(`records/${file}`), window.crypto.subtle);
      setCheck({ state: "done", problems });
    } catch (e) {
      setCheck({ state: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  return (
    <div className="pb-16">
      <section className="pt-9 sm:pt-12">
        <h1 className="max-w-[24ch] font-display text-[2.1rem] font-semibold leading-[1.06] tracking-[-0.02em] sm:text-[3rem]">Every brief, kept and chained.</h1>
        <p className="measure mt-4 text-lg text-soft">
          Each run writes one record with its inputs, model, forecast and brief. A record stores the hash of the one before it,
          so a changed or missing record breaks the chain. You can recompute every hash here, in your own browser.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <Button variant="solid" onClick={run} disabled={check.state === "running" || index.length === 0}>
            {check.state === "running" ? "Checking the chain" : "Check the chain"}
          </Button>
          <div aria-live="polite" className="text-[0.9375rem]">
            {check.state === "done" && check.problems.length === 0 && (
              <span className="inline-flex items-center gap-2 text-good"><CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Chain intact: {index.length === 1 ? "1 record matches its hash." : `${index.length} records match their hashes.`}</span>
            )}
            {check.state === "done" && check.problems.length > 0 && (
              <span className="inline-flex items-center gap-2 text-escalate"><ShieldAlert className="h-4 w-4" aria-hidden="true" /> Chain broken: {check.problems.length} problem{check.problems.length === 1 ? "" : "s"} found.</span>
            )}
            {check.state === "error" && <span className="text-escalate">Could not check the chain. {check.message}</span>}
          </div>
        </div>
        {check.state === "done" && check.problems.length > 0 && (
          <ul className="mt-3 list-disc pl-5 text-sm text-escalate">
            {check.problems.map((p, i) => <li key={i}>Record {p.id}: {p.problem}</li>)}
          </ul>
        )}
      </section>

      <Card className="mt-8">
        <CardHeader>
          <CardTitle>Records</CardTitle>
          <CardDescription>Newest first. Records are never edited or overwritten.</CardDescription>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-soft">No records yet. The first one appears after the next weekday run.</p>
          ) : (
            <Table>
              <thead><tr><Th>No.</Th><Th>Data through</Th><Th>Written</Th><Th>Flag</Th><Th className="text-right">Forecast</Th><Th className="text-right">Average</Th><Th>Hash</Th><Th><span className="sr-only">Open</span></Th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <Td className="num">{r.sequence}</Td>
                    <Td className="num">{r.as_of}</Td>
                    <Td>{dateTime(r.generated_at)}</Td>
                    <Td>{r.flag ? <Badge tone={TONE[r.flag]}>{r.flag === "HOLD" ? "Hold" : r.flag === "REVIEW" ? "Review" : "Escalate"}</Badge> : <span className="text-faint">none</span>}{r.degraded && <Badge tone="escalate" className="ml-2">Reduced inputs</Badge>}</Td>
                    <Td className="text-right num">{bp(r.forecast_bp)}</Td>
                    <Td className="text-right num">{bp(r.baseline_bp)}</Td>
                    <Td className="num text-[0.8125rem] text-soft">{r.hash.slice(0, 12)}</Td>
                    <Td><a className="font-medium text-accent underline underline-offset-4" href={`${DATA_BASE}records/${r.file}`}>Open</a></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
