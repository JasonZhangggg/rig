// Prints exactly the addresses Rig asks for each board's manual before the AI looks, to check them against the real
// hosts from a PC that can reach them.
//
//   pnpm --filter @rig/server exec vite-node scripts/manual-candidates.ts -- boards.json
//   echo '[{"maker":"MSI","model":"Z370-A PRO","code":"MS-7B48"}]' | pnpm --filter @rig/server exec vite-node scripts/manual-candidates.ts
//
// Input: a JSON list of { maker, model, code? }. Output: a JSON list of { maker, model, urls, fallbacks? }; for
// Gigabyte, fallbacks[i] is where Rig follows urls[i] when download.gigabyte.com redirects it (download1).

import { readFileSync } from "node:fs";
import { manualCandidatesFor } from "@rig/core";

const file = process.argv.slice(2).find((a) => a !== "--");
const text = readFileSync(file ?? 0, "utf8");
const boards: unknown = JSON.parse(text);
if (!Array.isArray(boards)) throw new Error("Give a JSON list of { maker, model, code? }.");

const out = boards.map((b) => {
  const { maker, model, code } = (b ?? {}) as Record<string, unknown>;
  if (typeof maker !== "string" || typeof model !== "string") throw new Error(`Each board needs a maker and a model: ${JSON.stringify(b)}`);
  return { maker, model, ...(typeof code === "string" ? { code } : {}), ...manualCandidatesFor(maker, model, typeof code === "string" ? code : undefined) };
});
process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
