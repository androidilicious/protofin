import type { DeskRecord, Qa, QaAnswer } from "./types";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Answers a typed question from the record's facts, with the routing table the pipeline wrote.
 *  The same rules as harness/analyst.py: refuse direction and trade questions, otherwise quote facts. */
export function answerFromRecord(question: string, record: DeskRecord, qa: Qa): QaAnswer {
  const q = question.toLowerCase();
  const facts = new Map(record.brief.facts.map((f) => [f.id, f]));
  const base = { question, author: "rules" };
  if (new RegExp(qa.routing.guard, "i").test(question)) {
    return { ...base, answer: qa.routing.refusal, outcome: "refused", cites: ["forecast"] };
  }
  const picked: string[] = [];
  for (const topic of qa.routing.topics) {
    if (!topic.keywords.some((k) => new RegExp("\\b" + escape(k)).test(q))) continue;
    for (const id of topic.facts) {
      for (const one of id === "@signals" ? qa.routing.signals : [id]) {
        if (facts.has(one) && !picked.includes(one)) picked.push(one);
      }
    }
  }
  const ids = picked.slice(0, 4);
  if (ids.length === 0) return { ...base, answer: qa.routing.nothing, outcome: "not covered", cites: [] };
  return { ...base, answer: ids.map((i) => `${facts.get(i)!.label}: ${facts.get(i)!.text} [${i}].`).join(" "), outcome: "answered", cites: ids };
}
