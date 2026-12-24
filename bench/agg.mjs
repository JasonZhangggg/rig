import { readdirSync, readFileSync } from "node:fs";
const self = new Map(), incl = new Map(); let total = 0, idle = 0;
const add = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v);
const short = (u) => u.replace(/^file:\/\//, "").replace(/.*node_modules\/(?!.*node_modules\/)/, "nm/").replace(/.*\/rig\/rig\//, "");
for (const f of readdirSync("/tmp/prof")) {
  const p = JSON.parse(readFileSync("/tmp/prof/" + f, "utf8")), by = new Map(p.nodes.map((n) => [n.id, n])), t = new Map();
  p.samples.forEach((id, i) => t.set(id, (t.get(id) ?? 0) + (p.timeDeltas[i] ?? 0) / 1000));
  const parent = new Map(); for (const n of p.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const key = (n) => `${n.callFrame.functionName || "(anon)"} ${short(n.callFrame.url)}:${n.callFrame.lineNumber + 1}`;
  for (const [id, ms] of t) {
    const n = by.get(id); if (n.callFrame.functionName === "(idle)") { idle += ms; continue; } total += ms; add(self, key(n), ms);
    const seen = new Set(); for (let x = id; x; x = parent.get(x)) { const k = key(by.get(x)); if (!seen.has(k)) { seen.add(k); add(incl, k, ms); } }
  }
}
const top = (m, n, f = () => true) => [...m].filter(([k]) => f(k)).sort((a, b) => b[1] - a[1]).slice(0, n).forEach(([k, v]) => console.log(`${(v / 1000).toFixed(1).padStart(7)}s ${(100 * v / total).toFixed(1).padStart(5)}%  ${k}`));
console.log(`PROF total busy ${(total / 1000).toFixed(1)}s idle ${(idle / 1000).toFixed(1)}s`);
console.log("PROF self"); top(self, 45);
console.log("PROF inclusive, Rig's own"); top(incl, 70, (k) => / (packages|apps)\//.test(k));
console.log("PROF inclusive, libraries"); top(incl, 45, (k) => / nm\//.test(k));
