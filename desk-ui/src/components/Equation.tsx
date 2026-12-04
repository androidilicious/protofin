import { Table, Td, Th } from "@/components/ui/table";
import type { Candidate, Forecast } from "@/lib/types";
import { pValue, pct, signed } from "@/lib/utils";

const paren = (v: number, digits = 2) => (v < 0 ? `(${signed(v, digits)})` : v.toFixed(digits));

/** The regression written out with today's numbers: average move plus weight times reading for each signal. */
export function Equation({ forecast, candidates }: { forecast: Forecast; candidates: Candidate[] }) {
  const tested = new Map(candidates.map((c) => [c.id, c]));
  const rows = [...forecast.contributions].sort((a, b) => Math.abs(b.contribution_bp) - Math.abs(a.contribution_bp));
  return (
    <div>
      <div className="rounded-md bg-sunken px-4 py-3">
        <div className="font-display text-lg font-semibold leading-snug">
          Expected move = average move + the sum of (weight × reading) for each signal
        </div>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[0.9375rem] num">
          <span className="font-semibold">{forecast.forecast_bp.toFixed(1)} bp</span>
          <span className="text-soft">≈</span>
          <span>{forecast.baseline_bp.toFixed(1)}</span>
          {rows.map((c) => (
            <span key={c.id} className="whitespace-nowrap"><span className="text-soft">+</span> {paren(c.weight_bp_per_unit)} × {paren(c.unusual)}</span>
          ))}
        </div>
      </div>
      <div className="mt-4">
        <Table>
          <thead><tr><Th>Signal in the model</Th><Th className="text-right">Weight</Th><Th className="text-right">Reading today</Th><Th className="text-right">Effect</Th><Th className="text-right">Score alone</Th><Th className="text-right">q</Th></tr></thead>
          <tbody>
            {rows.map((c) => {
              const t = tested.get(c.id);
              return (
                <tr key={c.id}>
                  <Td className="font-medium">{c.label}</Td>
                  <Td className="text-right num">{signed(c.weight_bp_per_unit, 2)}</Td>
                  <Td className="text-right num">{signed(c.unusual, 2)}</Td>
                  <Td className="whitespace-nowrap text-right num font-medium">{signed(c.contribution_bp)} bp</Td>
                  <Td className="text-right num">{pct(t?.r2)}</Td>
                  <Td className="text-right num">{pValue(t?.q)}</Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </div>
      <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-soft">
        <li><span className="font-medium text-ink">Weight</span>: basis points added to the forecast for each standard deviation the signal sits above its usual level. Learned from {forecast.training_periods} past periods and refit on every run.</li>
        <li><span className="font-medium text-ink">Reading today</span>: how many standard deviations the signal is from its usual level. Zero is usual.</li>
        <li><span className="font-medium text-ink">Effect</span>: weight times reading. The effects and the average move add up to the forecast, give or take rounding.</li>
        <li><span className="font-medium text-ink">Score alone and q</span>: why the signal is in the model. Alone, it cut forecast errors against the plain average guess by this much, and q at most 0.1 means that is unlikely to be luck after testing {candidates.length} candidates.</li>
      </ul>
    </div>
  );
}
