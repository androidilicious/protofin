import type { ReactNode } from "react";

/** A figure with the sentence that makes it mean something. A top rule, not a boxed card. */
export function Stat({ title, value, note }: { title: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="border-t-2 border-ink pt-3">
      <div className="text-sm text-soft">{title}</div>
      <div className="mt-1 font-display text-[1.75rem] font-semibold leading-tight num">{value}</div>
      {note && <div className="mt-1 text-[0.8125rem] leading-snug text-soft">{note}</div>}
    </div>
  );
}

export function PageHead({ title, lead }: { title: ReactNode; lead?: ReactNode }) {
  return (
    <section className="pt-8 sm:pt-10">
      <h1 className="max-w-[26ch] font-display text-[2rem] font-semibold leading-[1.06] tracking-[-0.02em] sm:text-[2.75rem]">{title}</h1>
      {lead && <p className="measure mt-3 text-lg text-soft">{lead}</p>}
    </section>
  );
}
