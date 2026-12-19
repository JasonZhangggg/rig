// For the check only: the pretend PC answers after 2.5 s, like the real helper starting behind Windows' prompt.
import { readFileSync, writeFileSync } from "node:fs";
const f = "apps/desktop/src/main.tsx";
const s = readFileSync(f, "utf8");
const from = "if (!inTauri) return new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts);";
if (!s.includes(from)) throw new Error("pickLink changed");
writeFileSync(f, s.replace(from, "if (!inTauri) { await new Promise((r) => setTimeout(r, 2500)); return new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts); }"));
