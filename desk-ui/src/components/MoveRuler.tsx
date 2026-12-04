import type { Forecast } from "@/lib/types";
import { bp, cn } from "@/lib/utils";

const FLAG_VAR = { HOLD: "--hold", REVIEW: "--review", ESCALATE: "--escalate" } as const;

function niceStep(span: number) {
  const steps = [1, 2, 5, 10, 20, 50];
  return steps.find((s) => span / s <= 8) ?? 100;
}

/** A ruler in basis points: where today's forecast sits among every past forecast and the alert lines. */
export function MoveRuler({ forecast, past, markerLabel = "Today" }: { forecast: Forecast; past: number[]; markerLabel?: string }) {
  const review = forecast.review_cut_bp;
  const escalate = forecast.escalate_cut_bp;
  const values = [...past, forecast.forecast_bp, forecast.baseline_bp];
  const sorted = [...past].sort((a, b) => a - b);
  const p995 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.995))] : forecast.forecast_bp;
  const lo = Math.max(0, Math.floor(Math.min(...values) * 0.9));
  const hi = Math.ceil(Math.max(p995, forecast.forecast_bp * 1.12, (escalate ?? 0) * 1.25, forecast.baseline_bp * 1.3));
  const x = (v: number) => `${(Math.min(Math.max((v - lo) / (hi - lo), 0), 1) * 100).toFixed(3)}%`;
  const step = niceStep(hi - lo);
  const ticks: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(t);
  const color = `hsl(var(${FLAG_VAR[forecast.flag]}))`;
  const markerLeft = (forecast.forecast_bp - lo) / (hi - lo);

  return (
    <figure className="mt-7" aria-label={`${markerLabel}: ${bp(forecast.forecast_bp)}. The average move is ${bp(forecast.baseline_bp)}.`}>
      <div className="relative h-[104px] select-none">
        {/* today's marker */}
        <div className="ruler-marker absolute top-0 z-10 flex -translate-x-1/2 flex-col items-center" style={{ left: x(forecast.forecast_bp) }}>
          <span
            className={cn("whitespace-nowrap rounded-sm px-2 py-0.5 text-sm font-semibold text-paper num", markerLeft > 0.85 && "-translate-x-1/3", markerLeft < 0.15 && "translate-x-1/3")}
            style={{ background: color }}
          >
            {markerLabel} {bp(forecast.forecast_bp)}
          </span>
          <span className="h-[46px] w-0.5" style={{ background: color }} />
        </div>

        {/* zones */}
        <div className="absolute inset-x-0 top-[38px] h-7 overflow-hidden rounded-sm bg-sunken">
          {review !== null && (
            <div className="absolute inset-y-0" style={{ left: x(review), right: escalate !== null ? `calc(100% - ${x(escalate)})` : 0, background: "hsl(var(--review) / 0.22)" }} />
          )}
          {escalate !== null && <div className="absolute inset-y-0 right-0" style={{ left: x(escalate), background: "hsl(var(--escalate) / 0.30)" }} />}
          <div className="absolute inset-y-0 w-0 border-l-2 border-dashed border-ink/60" style={{ left: x(forecast.baseline_bp) }} />
        </div>

        {/* every past forecast as a faint tick */}
        <svg className="absolute inset-x-0 top-[68px] h-4 w-full" preserveAspectRatio="none" viewBox="0 0 1000 16" aria-hidden="true">
          {past.map((v, i) => {
            const px = Math.min(Math.max((v - lo) / (hi - lo), 0), 1) * 1000;
            return <line key={i} x1={px} x2={px} y1="0" y2="16" stroke="hsl(var(--ink))" strokeOpacity="0.16" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />;
          })}
        </svg>

        {/* scale */}
        <div className="absolute inset-x-0 top-[86px] h-4">
          {ticks.map((t) => (
            <span key={t} className="absolute -translate-x-1/2 text-xs text-faint num" style={{ left: x(t) }}>
              {t}
            </span>
          ))}
        </div>
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-[0.8125rem] text-soft">
        <span className="inline-flex items-center gap-2">
          <span className="inline-block h-3 w-0 border-l-2 border-dashed border-ink/60" /> Average move {bp(forecast.baseline_bp)}
        </span>
        {review !== null && (
          <span className="inline-flex items-center gap-2">
            <span className="inline-block h-3 w-4 rounded-[2px]" style={{ background: "hsl(var(--review) / 0.35)" }} /> Review from {bp(review)}
          </span>
        )}
        {escalate !== null && (
          <span className="inline-flex items-center gap-2">
            <span className="inline-block h-3 w-4 rounded-[2px]" style={{ background: "hsl(var(--escalate) / 0.45)" }} /> Escalate from {bp(escalate)}
          </span>
        )}
        <span className="inline-flex items-center gap-2">
          <span className="inline-block h-3 w-px bg-ink/40" /> Each tick is one past forecast ({past.length})
        </span>
        <span className="text-faint">Scale in basis points</span>
      </figcaption>
    </figure>
  );
}
