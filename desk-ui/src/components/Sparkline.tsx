/** A small line of a signal's history in standard deviations from its usual level. Zero is the dashed line. */
export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  if (values.length < 2) return null;
  const lo = Math.min(-2, ...values);
  const hi = Math.max(2, ...values);
  const x = (i: number) => (i / (values.length - 1)) * 300;
  const y = (v: number) => 40 - ((v - lo) / (hi - lo)) * 40;
  const points = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <svg viewBox="0 0 300 40" preserveAspectRatio="none" className={className} aria-hidden="true">
      <line x1="0" x2="300" y1={y(0)} y2={y(0)} stroke="hsl(var(--faint))" strokeWidth="1" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
      <polyline points={points} fill="none" stroke="hsl(var(--accent))" strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      <circle cx={x(values.length - 1)} cy={y(values[values.length - 1])} r="2.5" fill="hsl(var(--accent))" />
    </svg>
  );
}

/** Where a reading sits between three standard deviations below and above its usual level. */
export function UnusualGauge({ now, before }: { now: number; before?: number | null }) {
  const pos = (v: number) => `${(Math.min(Math.max((v + 3) / 6, 0), 1) * 100).toFixed(2)}%`;
  return (
    <div className="relative h-7" role="img" aria-label={`${now.toFixed(2)} standard deviations from its usual level`}>
      <div className="absolute inset-x-0 top-2.5 h-2 rounded-[2px] bg-sunken" />
      <div className="absolute top-1.5 h-4 w-px bg-faint/60" style={{ left: "50%" }} />
      {[-2, 2].map((t) => <div key={t} className="absolute top-2.5 h-2 w-px bg-line" style={{ left: pos(t) }} />)}
      {before !== null && before !== undefined && (
        <div className="absolute top-2 h-3 w-3 -translate-x-1/2 rounded-full border border-faint bg-surface" style={{ left: pos(before) }} title="One month ago" />
      )}
      <div className="absolute top-1 h-5 w-1.5 -translate-x-1/2 rounded-[2px] bg-ink" style={{ left: pos(now) }} />
    </div>
  );
}
