import { Cited } from "@/components/Brief";
import { PageHead } from "@/components/Stat";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { answerFromRecord } from "@/lib/analyst";
import type { DeskRecord, Qa, QaAnswer } from "@/lib/types";
import { longDate } from "@/lib/utils";
import { type FormEvent, useState } from "react";

const OUTCOME = {
  answered: { tone: "good", word: "Answered from the record" },
  refused: { tone: "review", word: "Refused: outside what the system forecasts" },
  "not covered": { tone: "neutral", word: "Not in the record" },
} as const;

export function Ask({ record, qa }: { record: DeskRecord; qa: Qa }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [log, setLog] = useState<QaAnswer[]>([]);

  const ask = (question: string) => {
    const q = question.trim();
    if (!q) { setError("Type a question first."); return; }
    setError("");
    const ready = qa.answers.find((a) => a.question === q);
    setLog((l) => [ready ?? answerFromRecord(q, record, qa), ...l].slice(0, 12));
    setText("");
  };
  const submit = (e: FormEvent) => { e.preventDefault(); ask(text); };

  return (
    <div className="pb-16">
      <PageHead
        title="Ask about today's record."
        lead={<>Answers are built only from the facts in the record for {longDate(record.as_of)}, and each sentence shows the fact it came from. Questions about direction or trades are refused, because the system does not forecast them.</>}
      />
      <div className="mt-8 grid gap-6 xl:grid-cols-12">
        <div className="space-y-6 xl:col-span-7">
          <Card>
            <CardContent className="pt-5 sm:pt-6">
              <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
                <label htmlFor="ask" className="sr-only">Your question</label>
                <input id="ask" value={text} onChange={(e) => { setText(e.target.value); if (error) setError(""); }}
                  placeholder="Why is today a review?" autoComplete="off"
                  className="h-10 w-full rounded-md border border-line bg-surface px-3" />
                <Button type="submit" variant="solid" className="shrink-0">Ask</Button>
              </form>
              {error && <p role="alert" className="mt-2 text-sm text-escalate">{error}</p>}
              <div className="mt-4 flex flex-wrap gap-2">
                {qa.answers.map((a) => <Button key={a.question} size="sm" className="h-auto min-h-8 whitespace-normal py-1 text-left" onClick={() => ask(a.question)}>{a.question}</Button>)}
              </div>
            </CardContent>
          </Card>

          <div aria-live="polite" className="space-y-4">
            {log.length === 0 && <p className="text-soft">Pick a question above or type your own.</p>}
            {log.map((a, i) => (
              <Card key={`${a.question}-${log.length - i}`}>
                <CardContent className="pt-5 sm:pt-6">
                  <div className="font-semibold">{a.question}</div>
                  <p className="measure mt-2 leading-relaxed"><Cited body={a.answer} facts={record.brief.facts} /></p>
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-[0.8125rem] text-soft">
                    <Badge tone={OUTCOME[a.outcome].tone}>{OUTCOME[a.outcome].word}</Badge>
                    <span>{a.author === "rules" ? "Written by fixed rules, word for word from the facts." : "Written by a language model and checked against the facts."}</span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>

        <div className="space-y-6 xl:col-span-5">
          <Card>
            <CardHeader>
              <CardTitle>What an answer can draw on</CardTitle>
              <CardDescription>These {record.brief.facts.length} facts are the whole context. Nothing else is known to the analyst.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-line/70 text-sm">
                {record.brief.facts.map((f) => (
                  <li key={f.id} className="py-2">
                    <div className="font-medium">{f.label}</div>
                    <div className="text-[0.8125rem] text-soft">{f.text}</div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>How answers are kept honest</CardTitle></CardHeader>
            <CardContent>
              <ul className="list-disc space-y-1.5 pl-5 text-[0.9375rem] text-soft">
                <li>Every number in an answer must appear in a fact, exactly as written.</li>
                <li>Every answer must point to at least one fact.</li>
                <li>Any sentence that names a direction or a trade is rejected.</li>
                <li>On this page, answers are built by fixed rules. When the pipeline&rsquo;s language model is switched on, its answers to the standard questions pass the same checks or are replaced.</li>
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
