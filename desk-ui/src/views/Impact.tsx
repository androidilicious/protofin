import { PageHead, Stat } from "@/components/Stat";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Td, Th } from "@/components/ui/table";
import type { DeskRecord, Horizon } from "@/lib/types";
import { bp } from "@/lib/utils";
import { useEffect, useState } from "react";

const KEY = "desk-book";
function stored() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (v && Number.isFinite(v.value) && Number.isFinite(v.duration)) return v as { value: number; duration: number };
  } catch { /* private mode or bad value */ }
  return { value: 100, duration: 6 };
}

const money = (millions: number) => {
  const dollars = Math.abs(millions) * 1e6;
  if (dollars >= 1e9) return `$${(dollars / 1e9).toFixed(2)} billion`;
  if (dollars >= 1e6) return `$${(dollars / 1e6).toFixed(2)} million`;
  return `$${Math.round(dollars).toLocaleString("en-US")}`;
};

export function Impact({ record, horizon }: { record: DeskRecord; horizon: Horizon }) {
  const fc = record.forecasts[horizon];
  const [book, setBook] = useState(stored);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(book)); } catch { /* private mode */ } }, [book]);

  if (!fc || fc.status !== "ok") return <div className="pb-16"><PageHead title="No forecast for this horizon today." /></div>;

  const perBp = (book.value * book.duration) / 10000;            // $ million for one basis point
  const cost = (move: number) => perBp * move;
  const rows = [
    { name: "Expected move", note: "Today's forecast", move: fc.forecast_bp },
    ...(fc.range ? [
      { name: "A middling outcome", note: "Half of past moves were smaller", move: fc.range.p50_bp },
      { name: "A rough outcome", note: "One in four past moves was larger", move: fc.range.p75_bp },
      { name: "A bad outcome", note: "One in ten past moves was larger", move: fc.range.p90_bp },
    ] : []),
    { name: "The desk's large move", note: "The size the alert is tuned to catch", move: fc.material_move_bp },
  ];
  const field = "mt-1.5 h-10 w-full rounded-md border border-line bg-surface px-3 num focus-visible:outline-accent";

  return (
    <div className="pb-16">
      <PageHead
        title={<>A move of {bp(fc.forecast_bp)} would shift this book by about <span className="whitespace-nowrap num">{money(cost(fc.forecast_bp))}</span>.</>}
        lead={<>Up or down: the forecast gives a size, not a direction. Enter the book&rsquo;s size and its duration to see what the expected move over the {fc.label} means in dollars.</>}
      />

      <div className="mt-8 grid gap-6 xl:grid-cols-12">
        <Card className="xl:col-span-4">
          <CardHeader>
            <CardTitle>Your book</CardTitle>
            <CardDescription>Kept in this browser only. Nothing is sent anywhere.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label htmlFor="book-value" className="text-sm font-medium">Market value, $ million</label>
              <input id="book-value" type="number" inputMode="decimal" min={0} step={10} className={field} value={book.value}
                onChange={(e) => setBook((b) => ({ ...b, value: Math.max(0, Number(e.target.value) || 0) }))} />
            </div>
            <div>
              <label htmlFor="book-duration" className="text-sm font-medium">Duration, years</label>
              <input id="book-duration" type="number" inputMode="decimal" min={0} max={40} step={0.25} className={field} value={book.duration}
                onChange={(e) => setBook((b) => ({ ...b, duration: Math.min(40, Math.max(0, Number(e.target.value) || 0)) }))} />
              <p className="mt-1.5 text-[0.8125rem] text-soft">Duration is how sensitive the book is to rates. A duration of 6 means a 1 point rise in yields costs about 6% of its value.</p>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-6 xl:col-span-8">
          <div className="grid gap-6 sm:grid-cols-3">
            <Stat title="Per basis point" value={money(perBp)} note="What one hundredth of a point in the yield is worth to this book (its DV01)." />
            <Stat title="Expected move" value={money(cost(fc.forecast_bp))} note={<>From today&rsquo;s forecast of {bp(fc.forecast_bp)}.</>} />
            <Stat title="One in ten" value={fc.range ? money(cost(fc.range.p90_bp)) : "n/a"} note={fc.range ? <>If the move reaches {bp(fc.range.p90_bp)}, as one in ten did.</> : "Not enough history yet."} />
          </div>
          <Card>
            <CardHeader>
              <CardTitle>What each size of move would mean</CardTitle>
              <CardDescription>A gain if yields fall, a loss if they rise, for a book that owns bonds.</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <thead><tr><Th>Outcome</Th><Th className="text-right">Move</Th><Th className="text-right">Value change, either way</Th><Th className="text-right">Share of book</Th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.name}>
                      <Td><div className="font-medium">{r.name}</div><div className="text-[0.8125rem] text-soft">{r.note}</div></Td>
                      <Td className="text-right num">{bp(r.move)}</Td>
                      <Td className="text-right num font-medium">± {money(cost(r.move))}</Td>
                      <Td className="text-right num">{book.value > 0 ? `${((100 * cost(r.move)) / book.value).toFixed(2)}%` : "n/a"}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <p className="measure mt-4 text-sm text-soft">
                Value change is market value times duration times the move. It assumes every yield the book holds moves with the 10-year yield, and it leaves out convexity,
                so it is a rough first number, not a risk report.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
