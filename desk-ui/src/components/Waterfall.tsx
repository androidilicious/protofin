import type { Forecast } from "@/lib/types";
import { bp, signed } from "@/lib/utils";

const FLAG_VAR = { HOLD: "--hold", REVIEW: "--review", ESCALATE: "--escalate" } as const;

function unusualText(z: number) {
  const size = Math.abs(z);
  if (size < 0.25) return "close to its usual level";
  const side = z > 0 ? "above" : "below";
  return `${size.toFixed(2)} standard deviations ${side} its usual level`;
}

/** Average move, plus what each signal added or removed, equals the forecast. */
export function Waterfall({ forecast }: { forecast: Forecast }) {
  const rows = [...forecast.contributions].sort((a, b) => Math.abs(b.contribution_bp) - Math.abs(a.contribution_bp));
  let running = forecast.baseline_bp;
  const steps = rows.map((c) => {
    const from = running;
    running += c.contribution_bp;
    return { c, from, to: running };
  });
  const max = Math.max(forecast.forecast_bp, forecast.baseline_bp, ...steps.map((s) => Math.max(s.from, s.to))) * 1.08;
  const w = (v: number) => `${(Math.max(v, 0) / max) * 100}%`;
  const flagColor = `hsl(var(${FLAG_VAR[forecast.flag]}))`;

  const Row = ({ title, note, left, width, color, value, strong }: { title: string; note?: string; left: string; width: string; color: string; value: string; strong?: boolean }) => (
    <li className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 py-3 sm:grid-cols-[minmax(0,13.5rem)_1fr_5rem]">
      <div className="min-w-0">
        <div className={strong ? "font-semibold" : "font-medium"}>{title}</div>
        {note && <div className="text-[0.8125rem] text-soft">{note}</div>}
      </div>
      <div className="order-3 col-span-2 h-3 rounded-[2px] bg-sunken sm:order-none sm:col-span-1">
        <div className="relative h-full">
          <div className="absolute inset-y-0 rounded-[2px]" style={{ left, width, background: color, minWidth: 3 }} />
        </div>
      </div>
      <div className={`text-right num ${strong ? "font-semibold" : ""}`}>{value}</div>
    </li>
  );

  return (
    <ul className="divide-y divide-line/70">
      <Row title="Average move" note={`Mean of ${forecast.training_periods} past moves over the same horizon`} left="0%" width={w(forecast.baseline_bp)} color="hsl(var(--faint))" value={bp(forecast.baseline_bp)} />
      {steps.map(({ c, from, to }) => (
        <Row
          key={c.id}
          title={c.label}
          note={`${unusualText(c.unusual)}${c.value_note ? ". Raw reading not shown (licence)" : ""}`}
          left={w(Math.min(from, to))}
          width={w(Math.abs(to - from))}
          color={c.contribution_bp >= 0 ? "hsl(var(--accent))" : "hsl(var(--hold) / 0.55)"}
          value={`${signed(c.contribution_bp)} bp`}
        />
      ))}
      {forecast.contributions.length === 0 && (
        <li className="py-3 text-sm text-soft">{forecast.note ?? "No admitted signal is available, so the forecast is the plain average."}</li>
      )}
      <Row title="Forecast" left="0%" width={w(forecast.forecast_bp)} color={flagColor} value={bp(forecast.forecast_bp)} strong />
    </ul>
  );
}
