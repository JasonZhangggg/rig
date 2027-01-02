// node card-shots.mjs <outdir> : reads shots.txt, one "<page> <name> <query> [w] [dpr] [press|press]" a line
import { createRequire } from "node:module"; import { pathToFileURL } from "node:url"; import fs from "node:fs";
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const wt = process.cwd(), web = `${wt}/apps/web/`, req = createRequire(web), root = createRequire(`${wt}/package.json`);
const sk = `${web}proto/sketch.html`; if (fs.existsSync(sk)) fs.writeFileSync(sk, fs.readFileSync(sk, "utf8").replace("/@fs/__UI__", `/@fs${wt}/packages/ui`));
const { createServer } = await import(pathToFileURL(req.resolve("vite")).href);
const pw = await import(pathToFileURL(root.resolve("playwright")).href); const chromium = (pw.default ?? pw).chromium;
const s = await createServer({ root: web, configFile: `${web}vite.config.ts`, server: { port: 0, host: "127.0.0.1", proxy: {}, hmr: false, fs: { strict: false } }, logLevel: "error" }); await s.listen();
const url = s.resolvedUrls.local[0], b = await chromium.launch(); let bad = 0;
const one = async (l) => {
  const [page, name, q, w = "900", dpr = "1", ...pr] = l.split(/\s+/); const press = pr.join(" ").split("|").filter(Boolean);
  const p = await b.newPage({ viewport: { width: +w, height: 760 }, deviceScaleFactor: +dpr, reducedMotion: "reduce" }); const e = [];
  p.on("pageerror", (x) => e.push(x.message)); p.on("console", (m) => m.type() === "error" && e.push(m.text()));
  await p.goto(`${url}proto/${page}.html?${q}`); await p.waitForSelector(".thread", { timeout: 90000 }).catch(() => e.push("no thread"));
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(250);
  for (const t of press) { await p.getByText(t, { exact: true }).first().click({ timeout: 4000 }).catch((x) => e.push(`press ${t}: ${x.message.split("\n")[0]}`)); await p.waitForTimeout(800); }
  const el = await p.$(".thread"); if (el) { const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (wide > 0) e.push(`scrolls sideways by ${wide}px`); await el.screenshot({ path: `${out}/${name}.png` }); }
  console.log(name, e.length ? `PROBLEM ${e.join(" | ").slice(0, 600)}` : "ok"); if (e.length) bad++; await p.close();
};
const lines = fs.readFileSync("shots.txt", "utf8").split("\n").map((l) => l.trim()).filter(Boolean); await one(lines.shift());
await Promise.all([0, 1, 2, 3].map(async () => { while (lines.length) await one(lines.shift()); }));
console.log(`${bad} with problems`); await b.close(); await s.close(); process.exit(0);
