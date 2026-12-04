import type { ChallengeNote, DeskRecord, Fact } from "@/lib/types";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AlertTriangle, CircleAlert, Info, MessageSquareText } from "lucide-react";

const LABELS = ["FLAG:", "SIZE:", "WHY:", "COUNTERPOINT:", "CONFIDENCE:", "TRACE:"] as const;
const TITLES: Record<string, string> = { "SIZE:": "Size", "WHY:": "Why", "COUNTERPOINT:": "Counterpoint", "CONFIDENCE:": "Confidence" };

function sections(text: string) {
  const out: { label: string; body: string }[] = [];
  const found = LABELS.map((l) => ({ l, at: text.indexOf(l) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at);
  found.forEach((f, i) => {
    const end = i + 1 < found.length ? found[i + 1].at : text.length;
    out.push({ label: f.l, body: text.slice(f.at + f.l.length, end).trim() });
  });
  return out;
}

export function Cited({ body, facts }: { body: string; facts: Fact[] }) {
  const byId = new Map(facts.map((f) => [f.id, f]));
  const parts = body.split(/(\[[a-z0-9_]+\])/g);
  return (
    <>
      {parts.map((part, i) => {
        const m = /^\[([a-z0-9_]+)\]$/.exec(part);
        if (!m) return <span key={i}>{part}</span>;
        const fact = byId.get(m[1]);
        if (!fact) return <span key={i} className="text-escalate">{part}</span>;
        return (
          <Tooltip key={i}>
            <TooltipTrigger asChild>
              <button type="button" className="mx-0.5 inline-flex translate-y-[-1px] items-center rounded-sm border border-accent/35 bg-accent/10 px-1.5 text-[0.6875rem] font-medium leading-5 text-accent hover:bg-accent/20">
                {fact.label}
              </button>
            </TooltipTrigger>
            <TooltipContent>
              <div className="font-medium">{fact.label}</div>
              <div className="mt-0.5 opacity-85">{fact.text}</div>
            </TooltipContent>
          </Tooltip>
        );
      })}
    </>
  );
}

export function Brief({ record }: { record: DeskRecord }) {
  const { brief } = record;
  if (!brief.checks.passed && brief.facts.length === 0) {
    return <p className="text-escalate">{brief.text}</p>;
  }
  const parts = sections(brief.text).filter((s) => TITLES[s.label]);
  return (
    <div>
      <dl className="space-y-4">
        {parts.map((s) => (
          <div key={s.label} className="grid gap-1 sm:grid-cols-[7.5rem_1fr] sm:gap-4">
            <dt className="text-sm font-semibold text-soft">{TITLES[s.label]}</dt>
            <dd className="measure leading-relaxed"><Cited body={s.body} facts={brief.facts} /></dd>
          </div>
        ))}
      </dl>
      <p className="mt-5 border-t border-line/70 pt-3 text-[0.8125rem] text-soft">
        {brief.author === "template"
          ? "Written by a fixed template from the record's numbers. "
          : "Written by a language model from the record's numbers, then checked by code. "}
        Every number above was matched against the record before publishing. Select a source tag to see the fact behind a sentence.
        {brief.model_attempt && !brief.model_attempt.passed && " A language-model draft was rejected by the checks, so the template was used."}
      </p>
    </div>
  );
}

const ICON = { info: Info, caution: CircleAlert, warning: AlertTriangle, reviewer: MessageSquareText } as const;
const TONE = { info: "text-faint", caution: "text-review", warning: "text-escalate", reviewer: "text-accent" } as const;
const WORD = { info: "Note", caution: "Caution", warning: "Warning", reviewer: "Reviewer" } as const;

export function Challenge({ notes }: { notes: ChallengeNote[] }) {
  const order = { warning: 0, caution: 1, reviewer: 2, info: 3 } as const;
  const sorted = [...notes].sort((a, b) => order[a.level] - order[b.level]);
  return (
    <ul className="space-y-3">
      {sorted.map((n, i) => {
        const Icon = ICON[n.level];
        return (
          <li key={i} className="flex gap-3">
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${TONE[n.level]}`} aria-hidden="true" />
            <p className="measure text-[0.9375rem]">
              <span className={`font-semibold ${TONE[n.level]}`}>{WORD[n.level]}. </span>
              {n.text}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
