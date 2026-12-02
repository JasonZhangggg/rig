// Throwaway measurement lab for the visualization hill climb. Lives only on claude/viz-lab.
// Usage: node viz-lab.mjs <baseUrl> <outDir> <tag> <rep> [shots]
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";

const [base, out, tag, rep, shots] = process.argv.slice(2);
mkdirSync(`${out}/shots`, { recursive: true });
const result = { tag, rep: Number(rep), cases: {}, errors: [], warnings: [] };

const counters = () => {
  const g = (window.__gl = { draws: 0, contexts: 0, lost: 0 });
  for (const P of [window.WebGL2RenderingContext?.prototype, window.WebGLRenderingContext?.prototype]) {
    if (!P) continue;
    for (const k of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
      const f = P[k];
      if (f) P[k] = function (...a) { g.draws++; return f.apply(this, a); };
    }
  }
  const gc = HTMLCanvasElement.prototype.getContext;
  const seen = new WeakSet();
  HTMLCanvasElement.prototype.getContext = function (t, ...a) {
    const c = gc.call(this, t, ...a);
    if (c && /webgl/.test(t) && !seen.has(c)) {
      seen.add(c);
      g.contexts++;
      this.addEventListener("webglcontextlost", () => { g.lost++; this.dataset.lost = "1"; });
    }
    return c;
  };
  window.__ticks = [];
  let last = 0;
  const tick = (t) => { window.__ticks.push([t, g.draws - last]); last = g.draws; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
};

const launch = () => chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
let browser = await launch();

async function open(vp = { width: 1280, height: 800 }, scale = 1) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: scale });
  await ctx.addInitScript(counters);
  const p = await ctx.newPage();
  p.on("console", (m) => {
    const t = m.text();
    if (m.type() === "error") result.errors.push(t.slice(0, 200));
    else if (m.type() === "warning" && /webgl|context|three/i.test(t)) result.warnings.push(t.slice(0, 200));
  });
  p.on("pageerror", (e) => result.errors.push(`pageerror: ${String(e.message).slice(0, 200)}`));
  return { ctx, p };
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : null; };
const ticksSince = (p, t0) => p.evaluate((t0) => window.__ticks.filter(([t]) => t >= t0), t0);
const now = (p) => p.evaluate(() => performance.now());
const gl = (p) => p.evaluate(() => ({ ...window.__gl }));

/** Drags across the canvas for about 1.5 s and reads the frames drawn meanwhile. */
async function orbit(p, sel = "canvas", steps = 90) {
  const box = await p.locator(sel).first().boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await p.mouse.move(cx - 150, cy);
  await p.waitForTimeout(300);
  const t0 = await now(p);
  await p.mouse.down();
  for (let i = 0; i < steps; i++) { await p.mouse.move(cx - 150 + i * (300 / steps), cy + Math.sin(i / 9) * 30); await p.waitForTimeout(16); }
  await p.mouse.up();
  const t1 = await now(p);
  const ticks = (await ticksSince(p, t0)).filter(([t]) => t <= t1);
  const drawn = ticks.filter(([, d]) => d > 0);
  const gaps = ticks.slice(1).map(([t], i) => t - ticks[i][0]);
  return { frames: drawn.length, frameP50: +median(gaps)?.toFixed(1), frameP95: +pct(gaps, 0.95)?.toFixed(1), drawsPerFrame: median(drawn.map(([, d]) => d)) };
}

/** Draw calls per second with nobody touching anything. */
async function idle(p, ms = 3000) {
  await p.mouse.move(2, 2);
  await p.waitForTimeout(4000);
  const a = await gl(p);
  await p.waitForTimeout(ms);
  const b = await gl(p);
  return +((b.draws - a.draws) / (ms / 1000)).toFixed(1);
}

/** How much a picture varies: near 0 means a blank (one-colour) canvas. */
async function spread(p, sel) {
  const buf = await p.locator(sel).first().screenshot();
  const png = PNG.sync.read(buf);
  let n = 0, s = 0, s2 = 0;
  for (let i = 0; i < png.data.length; i += 16) { const v = (png.data[i] + png.data[i + 1] + png.data[i + 2]) / 3; n++; s += v; s2 += v * v; }
  return +Math.sqrt(s2 / n - (s / n) ** 2).toFixed(1);
}

async function step(name, f) {
  const t = Date.now();
  try { result.cases[name] = { ...(await f()), wallMs: Date.now() - t }; }
  catch (e) { result.cases[name] = { fail: String(e.message).split("\n")[0].slice(0, 200) }; }
}

async function proto(query, steps = 90) {
  const { ctx, p } = await open();
  const t0 = Date.now();
  await p.goto(`${base}/proto/?${query}`);
  await p.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  const ready = Date.now() - t0;
  const stats = await p.evaluate(() => window.__stats);
  const o = await orbit(p, "#stage canvas", steps);
  const idleDraws = await idle(p);
  const g = await gl(p);
  await ctx.close();
  return { readyMs: ready, calls: stats.calls, triangles: stats.triangles, buildMs: stats.buildMs ?? stats.ms, ...o, idleDraws, contexts: g.contexts };
}

async function app(hash, { pc = "demo-atlas", vp, scale } = {}) {
  const { ctx, p } = await open(vp, scale);
  await p.addInitScript((pc) => { try { localStorage.setItem("rig.pc", pc); } catch {} }, pc);
  await p.goto(`${base}/app/?demo#${hash}`);
  return { ctx, p };
}

async function closeUp(p, part) {
  const t0 = await now(p);
  await p.getByRole("button", { name: new RegExp(`^${part}`) }).first().click({ timeout: 30000 });
  await p.waitForTimeout(1500);
  return (await now(p)) - t0;
}

// ---------- the cases ----------

await step("pc-north", () => proto("build=north", 30));
await step("board-atlas", () => proto("board="));
await step("board-msi", () => proto("board=&read=msi"));

await step("app-pc", async () => {
  const { ctx, p } = await app("pc");
  await p.locator(".stage canvas").first().waitFor({ timeout: 60000 });
  await p.waitForTimeout(2500);
  const o = await orbit(p, ".stage canvas", 40);
  const idleDraws = await idle(p);
  await ctx.close();
  return { ...o, idleDraws };
});

for (const [name, part] of [["gpu", "Graphics card"], ["board", "Motherboard"]]) {
  await step(`app-${name}`, async () => {
    const { ctx, p } = await app("pc");
    await p.locator(".stage canvas").first().waitFor({ timeout: 60000 });
    await p.waitForTimeout(1500);
    const openMs = await closeUp(p, part);
    await p.waitForTimeout(1200);
    const canvases = await p.locator("canvas").count();
    const sel = ".board-stage canvas";
    const o = await orbit(p, sel);
    const idleDraws = await idle(p);
    await ctx.close();
    return { openMs: Math.round(openMs), ...o, idleDraws, canvases };
  });
}

await step("app-laptop", async () => {
  const { ctx, p } = await app("pc", { pc: "demo-pebble" });
  await p.locator(".stage canvas").first().waitFor({ timeout: 60000 });
  await p.waitForTimeout(2500);
  const o = await orbit(p, ".stage canvas");
  const idleDraws = await idle(p);
  await ctx.close();
  return { ...o, idleDraws };
});

// Open and close the board and card close-ups many times: contexts made, contexts the browser dropped, and whether the PC still draws.
await step("churn", async () => {
  const { ctx, p } = await app("pc");
  await p.locator(".stage canvas").first().waitFor({ timeout: 60000 });
  await p.waitForTimeout(1500);
  for (let i = 0; i < 20; i++) {
    await p.getByRole("button", { name: i % 2 ? /^Graphics card/ : /^Motherboard/ }).first().click();
    await p.waitForTimeout(700);
    await p.getByRole("button", { name: "All parts" }).first().click();
    await p.waitForTimeout(700);
  }
  await p.waitForTimeout(1500);
  const g = await gl(p);
  const pcLost = await p.evaluate(() => (document.querySelector(".stage canvas")?.dataset.lost ? 1 : 0));
  const live = await p.evaluate(() => [...document.querySelectorAll("canvas")].filter((c) => !c.dataset.lost).length);
  const still = await spread(p, ".stage canvas");
  const o = await orbit(p, ".stage canvas", 20);
  await p.waitForTimeout(800);
  const pic = await spread(p, ".stage canvas");
  if (Number(rep) === 1) await p.screenshot({ path: `${out}/shots/${tag}-churn.png` });
  await ctx.close();
  return { contexts: g.contexts, lost: g.lost, pcLost, live, stillSpread: still, drawnAfter: o.frames, spreadAfter: pic };
});

// The browser takes the GPU away and gives it back: does each view draw again?
await step("ctxloss", async () => {
  const out = {};
  for (const [name, part] of [["pc", null], ["gpu", "Graphics card"], ["board", "Motherboard"]]) {
    const { ctx, p } = await app("pc");
    await p.locator(".stage canvas").first().waitFor({ timeout: 60000 });
    await p.waitForTimeout(1500);
    if (part) { await closeUp(p, part); await p.waitForTimeout(1000); }
    const sel = part ? ".board-stage canvas" : ".stage canvas";
    const before = await spread(p, sel);
    const handle = await p.locator(sel).first().elementHandle();
    await handle.evaluate((c) => { const x = c.getContext("webgl2") ?? c.getContext("webgl"); const e = x?.getExtension("WEBGL_lose_context"); e?.loseContext(); window.__lose = e; });
    await p.waitForTimeout(400);
    await p.evaluate(() => window.__lose?.restoreContext());
    await p.waitForTimeout(2500);
    const alone = await spread(p, sel);
    if (Number(rep) === 1) await p.locator(sel).first().screenshot({ path: `${out}/shots/${tag}-ctxloss-${name}.png` });
    await orbit(p, sel, 20);
    await p.waitForTimeout(800);
    const touched = await spread(p, sel);
    out[`${name}Before`] = before; out[`${name}Alone`] = alone; out[`${name}AloneRatio`] = +(alone / before).toFixed(2); out[`${name}Touched`] = touched;
    await ctx.close();
  }
  return out;
});

// A manual page at the most zoom on a sharp phone-like screen, and turning pages.
await step("manual", async () => {
  const { ctx, p } = await app("manuals", { vp: { width: 1280, height: 900 }, scale: 3 });
  const t0 = Date.now();
  await p.getByRole("button", { name: "Open manual" }).first().click({ timeout: 60000 });
  const page = p.getByRole("img", { name: /^Page 1 of/ });
  await page.waitFor({ timeout: 30000 });
  await p.waitForFunction(() => !document.querySelector(".mv-canvas.drawing"), null, { timeout: 30000 });
  const firstMs = Date.now() - t0;
  let zoomFail = 0, zoomMs = 0;
  const zin = p.getByRole("button", { name: "Zoom in" });
  while (await zin.isEnabled()) {
    const t = Date.now();
    await zin.click();
    await p.waitForTimeout(50);
    await p.waitForFunction(() => !document.querySelector(".mv-canvas.drawing"), null, { timeout: 30000 }).catch(() => {});
    zoomMs = Date.now() - t;
    if (await p.getByText(/couldn't draw page/).count()) zoomFail++;
  }
  const turns = [];
  let turnFail = 0;
  for (let i = 0; i < 6; i++) {
    const next = p.getByRole("button", { name: "Next page" });
    if (!(await next.isEnabled())) break;
    const t = Date.now();
    await next.click();
    await p.waitForTimeout(30);
    await p.waitForFunction(() => !document.querySelector(".mv-canvas.drawing"), null, { timeout: 30000 }).catch(() => {});
    turns.push(Date.now() - t);
    if (await p.getByText(/couldn't draw page/).count()) turnFail++;
  }
  const px = await p.evaluate(() => { const c = document.querySelector(".mv-canvas"); return c ? c.width * c.height : 0; });
  await ctx.close();
  return { firstMs, zoomMs, zoomFail, turnMs: median(turns), turnFail, canvasMP: +(px / 1e6).toFixed(1) };
});

// ---------- pictures ----------

if (shots) {
  await browser.close().catch(() => {});
  browser = await launch();
  const snap = async (name, f) => {
    try { await f(); } catch (e) { result.errors.push(`shot ${name}: ${String(e.message).split("\n")[0]}`); }
  };
  const big = { width: 1440, height: 900 };
  for (const [name, q] of [["proto-north", "build=north"], ["proto-o11", "build=o11"], ["proto-board", "board="], ["proto-board-msi", "board=&read=msi"]]) {
    await snap(name, async () => {
      const ctx = await browser.newContext({ viewport: big, deviceScaleFactor: 1 });
      ctx.setDefaultTimeout(90000);
      const p = await ctx.newPage();
      await p.goto(`${base}/proto/?${q}`, { timeout: 90000 });
      await p.waitForFunction(() => window.__ready, null, { timeout: 90000 });
      await p.waitForTimeout(800);
      await p.screenshot({ path: `${out}/shots/${tag}-${name}.png` });
      await ctx.close();
    });
  }
  for (const [name, hash, part, pc, vp] of [
    ["app-pc", "pc", null, "demo-atlas", big], ["app-gpu", "pc", "Graphics card", "demo-atlas", big], ["app-board", "pc", "Motherboard", "demo-atlas", big],
    ["app-laptop", "pc", null, "demo-pebble", big], ["app-home", "overview", null, "demo-atlas", big], ["phone-pc", "pc", null, "demo-atlas", { width: 390, height: 844 }],
  ]) {
    await snap(name, async () => {
      const { ctx, p } = await app(hash, { pc, vp, scale: 2 });
      await p.locator(".stage canvas").first().waitFor({ timeout: 60000 }).catch(() => {});
      await p.waitForTimeout(2500);
      if (part) { await closeUp(p, part); await p.waitForTimeout(1500); }
      await p.mouse.move(2, 2);
      await p.waitForTimeout(600);
      await p.screenshot({ path: `${out}/shots/${tag}-${name}.png` });
      await ctx.close();
    });
  }
}

await browser.close().catch(() => {});
writeFileSync(`${out}/${tag}-${rep}.json`, JSON.stringify(result, null, 1));
console.log(JSON.stringify(result));
