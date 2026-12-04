import type { ReactNode } from "react";

/** A labelled range input. The value is shown beside the label so it can be read without dragging. */
export function Slider({ id, label, value, min, max, step, onChange, display, note }: {
  id: string; label: ReactNode; value: number; min: number; max: number; step: number;
  onChange: (v: number) => void; display: ReactNode; note?: ReactNode;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium">{label}</label>
        <span className="text-sm num">{display}</span>
      </div>
      <input id={id} type="range" className="desk-range mt-2 w-full" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(Number(e.target.value))} />
      {note && <div className="mt-1 text-[0.8125rem] text-soft">{note}</div>}
    </div>
  );
}
