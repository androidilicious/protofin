// Re-check the record chain with the same code the page runs in the browser.
//   node scripts/verify-chain.mjs [records_dir]
import { readFile } from "node:fs/promises";
import path from "node:path";
import { webcrypto } from "node:crypto";
import { fileURLToPath } from "node:url";
import { verifyChain } from "../src/lib/canonical.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = process.argv[2] || path.resolve(here, "../../site/data/desk/records");
const index = JSON.parse(await readFile(path.join(dir, "index.json"), "utf8"));
const problems = await verifyChain(index, async (f) => JSON.parse(await readFile(path.join(dir, f), "utf8")), webcrypto.subtle);
if (problems.length === 0) {
  console.log(`chain ok: ${index.length} record(s)`);
} else {
  for (const p of problems) console.log(`record ${p.id}: ${p.problem}`);
  process.exit(1);
}
