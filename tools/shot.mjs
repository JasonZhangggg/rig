#!/usr/bin/env node
// Pictures of Rig's pages with the demo PCs, as soon as each page has settled:
//   node tools/shot.mjs <folder> logs=#logs gpu=#pc/gpu                        pages of the app
//   node tools/shot.mjs <folder> --dark --size 420x860 --pc comet logs=#logs   dark, on a phone, the demo laptop
//   node tools/shot.mjs <folder> --3d pc=#pc "north=/proto/?build=north"       with the 3D PC drawn
// The 3D PC is off unless you ask for it. Without a graphics card every frame of it takes about a second, and the app
// gets it ready behind every page, so each picture used to wait for it. With it off, pages show what a PC without 3D shows.
// It starts the website by itself, or uses one that runs already: --url http://127.0.0.1:5173
// Needs Playwright's Chromium, or CHROMIUM=<path to one>.
// To press things first, import openPages() and settled() in a script of your own.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const web = fileURLToPath(new URL("../apps/web/", import.meta.url));

/** Runs in the page before anything else: notes when it last changed, and every 3D view it makes. */
function watch() {
  window.__changed = performance.now();
  window.__views = new Set();
  new MutationObserver(() => { window.__changed = performance.now(); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  // Each frame waits for the one before it. A page hands frames over far faster than a processor can draw them, and the
  // picture then waits for every one in the queue: often a dozen, all the same.
  const clear = WebGL2RenderingContext.prototype.clear;
  WebGL2RenderingContext.prototype.clear = function (...a) {
    this.readPixels(0, 0, 1, 1, this.RGBA, this.UNSIGNED_BYTE, new Uint8Array(4));
    window.__views.add(this);
    window.__changed = performance.now();
    return clear.apply(this, a);
  };
}

/**
 * Waits until nothing on the page has changed for `quiet` ms and its 3D views, if any, have finished drawing. A page that
 * says it's still reading or checking gets up to five seconds more.
 */
export async function settled(page, { quiet = 400, timeout = 60_000 } = {}) {
  await page.waitForFunction((quiet) => {
    if (document.readyState !== "complete" || document.fonts.status !== "loaded" || performance.now() - window.__changed < quiet) return false;
    const busy = document.querySelector("[aria-busy=true], .loading, .shimmer") || /\b(Checking|Reading|Looking|Loading)\b[^.\n]*…/.test(document.body.innerText);
    if (busy && performance.now() < 5000 + (window.__busy ??= performance.now())) return false;
    // Reading a pixel back waits for the last frame to be drawn.
    const from = performance.now();
    for (const g of window.__views) g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4));
    if (performance.now() - from > 50) { window.__changed = performance.now(); return false; }
    return true;
  }, quiet, { polling: 50, timeout });
}

/**
 * A browser and the website to open pages in. `open("#logs")` gives a settled Playwright page of the demo app; a
 * path like "/proto/?build=north" opens that page instead. Close it with `close()`.
 */
export async function openPages({ url, size = "1280x860", dark = false, scale = 1, threeD = false, pc = "atlas" } = {}) {
  let server;
  if (!url) {
    const { createServer } = await import(pathToFileURL(createRequire(web).resolve("vite")).href);
    server = await createServer({ root: web, configFile: path.join(web, "vite.config.ts"), logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false } });
    await server.listen();
    url = `http://127.0.0.1:${server.httpServer.address().port}`;
  }
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || undefined,
    args: ["--no-sandbox", ...(threeD ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--disable-3d-apis"])],
  });
  const [width, height] = size.split("x").map(Number);
  // With less motion, every animation is at its end from the start.
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, colorScheme: dark ? "dark" : "light", reducedMotion: "reduce" });
  await context.addInitScript(watch);
  // The demo PC to show, and past the question of how Rig's AI should run, which covers the page on a first visit.
  await context.addInitScript((pc) => { localStorage.setItem("rig.pc", `demo-${pc}`); localStorage.setItem("rig.ai.later", "1"); }, pc);
  return {
    async open(at) {
      const page = await context.newPage();
      page.on("pageerror", (e) => console.error(`${at}: ${e.message}`));
      await page.goto(url + (at.startsWith("#") ? `/app/?demo${at}` : at));
      await settled(page);
      return page;
    },
    async close() { await browser.close(); await server?.close(); },
  };
}

async function main() {
  const { values: v, positionals: [folder, ...shots] } = parseArgs({
    allowPositionals: true,
    options: { url: { type: "string" }, size: { type: "string" }, scale: { type: "string" }, pc: { type: "string" }, dark: { type: "boolean" }, full: { type: "boolean" }, "3d": { type: "boolean" } },
  });
  if (!shots.length || shots.some((s) => s.indexOf("=") < 1)) { console.error('Say where to put the pictures and which pages, like: node tools/shot.mjs /tmp/shots logs=#logs'); return 1; }
  fs.mkdirSync(folder, { recursive: true });
  const pages = await openPages({ url: v.url, size: v.size, dark: v.dark, scale: Number(v.scale ?? 1), threeD: v["3d"], pc: v.pc });
  try {
    // Two at a time: more only wait for each other on four cores.
    const queue = [...shots];
    await Promise.all([0, 1].map(async () => {
      for (let s; (s = queue.shift());) {
        const i = s.indexOf("="), name = s.slice(0, i), from = performance.now();
        const page = await pages.open(s.slice(i + 1)), file = path.join(folder, `${name}.png`);
        await page.screenshot({ path: file, fullPage: v.full });
        await page.close();
        console.log(`${file}  ${((performance.now() - from) / 1000).toFixed(1)} s`);
      }
    }));
  } finally { await pages.close(); }
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = await main();
