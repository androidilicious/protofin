// The same fixed text form of a record body that harness/record.py hashes: keys sorted, no
// spaces, numbers as JSON.stringify writes them. Shared by the page and by scripts/verify-chain.mjs.
export function canonical(value) {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
}

export const GENESIS = "0".repeat(64);

export async function sha256Hex(text, subtle) {
  const bytes = new TextEncoder().encode(text);
  const digest = await subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// index: rows of records/index.json. load(file) returns the parsed record. Returns a list of problems.
export async function verifyChain(index, load, subtle) {
  const problems = [];
  let previous = GENESIS;
  for (let n = 0; n < index.length; n++) {
    const row = index[n];
    let rec;
    try {
      rec = await load(row.file);
    } catch (e) {
      problems.push({ id: row.id, problem: "cannot be read" });
      previous = row.hash;
      continue;
    }
    const { chain, ...body } = rec;
    if (!chain) {
      problems.push({ id: row.id, problem: "has no chain block" });
      continue;
    }
    if (chain.sequence !== n + 1) problems.push({ id: row.id, problem: `sequence is ${chain.sequence}, expected ${n + 1}` });
    if (chain.previous_hash !== previous) problems.push({ id: row.id, problem: "does not point at the record before it" });
    const expected = await sha256Hex(chain.previous_hash + canonical(body), subtle);
    if (expected !== chain.hash) problems.push({ id: row.id, problem: "contents do not match its hash (edited after sealing)" });
    if (row.hash !== chain.hash) problems.push({ id: row.id, problem: "index and record disagree on the hash" });
    previous = chain.hash;
  }
  return problems;
}
