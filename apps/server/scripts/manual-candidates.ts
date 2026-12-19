// Prints exactly the addresses Rig asks for each board's manual before the AI looks, in order and within a search's
// budget, to check them against the real hosts from a PC that can reach them.
//
//   pnpm --filter @rig/server exec vite-node scripts/manual-candidates.ts -- boards.json [--budget 45]
//   echo '[{"maker":"MSI","model":"Z370-A PRO","code":"MS-7B48"}]' | pnpm --filter @rig/server exec vite-node scripts/manual-candidates.ts
//
// Input: a JSON list of { maker, model, code? }. Output: a JSON list, one entry a board:
//   { maker, model, code?, budget, kind: "files", tries: [{ url, fallback? }] }  MSI, Gigabyte and ASRock (any other
//     maker gets no tries). For Gigabyte, fallback is where Rig follows url when download.gigabyte.com redirects it
//     (download1), or null when that redirect counts as a miss.
//   { maker, model, budget, kind: "asus", tries: [], listUrl }  ASUS: Rig reads this list, then checks up to three of
//     the files it names.

import { readFileSync } from "node:fs";
import { MANUAL_PROBE_BUDGET, makerId, manualCandidatesFor } from "@rig/core";
import { probeBudget } from "../src/manuals";

const args = process.argv.slice(2).filter((a) => a !== "--");
const at = args.indexOf("--budget");
const budget = at >= 0 ? probeBudget(args.splice(at, 2)[1]) : MANUAL_PROBE_BUDGET;
const text = readFileSync(args[0] ?? 0, "utf8");
const boards: unknown = JSON.parse(text);
if (!Array.isArray(boards)) throw new Error("Give a JSON list of { maker, model, code? }.");

const out = boards.map((b) => {
  const { maker, model, code } = (b ?? {}) as Record<string, unknown>;
  if (typeof maker !== "string" || typeof model !== "string") throw new Error(`Each board needs a maker and a model: ${JSON.stringify(b)}`);
  const c = typeof code === "string" ? code : undefined;
  const { urls, fallbacks } = manualCandidatesFor(maker, model, c, budget);
  const who = { maker, model, ...(c ? { code: c } : {}), budget };
  if (makerId(maker) === "asus") return { ...who, kind: "asus", tries: [], ...(urls[0] ? { listUrl: urls[0] } : {}) };
  return { ...who, kind: "files", tries: urls.map((url, i) => (fallbacks ? { url, fallback: fallbacks[i] ?? null } : { url })) };
});
process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
