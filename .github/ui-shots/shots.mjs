// Pictures for review of the matte, mesh, logo, cooling, drives and compact-cards PR. Not part of the app.
// Usage: node shots.mjs <origin> <prefix> <scheme>
import { chromium } from "playwright";
const [, , origin, prefix, scheme = "dark"] = process.argv;
const out = process.env.OUT ?? "shots";
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: scheme });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("pageerror", e.message));
const shot = async (name, opts = {}) => { await p.screenshot({ path: `${out}/${prefix}-${name}.png`, ...opts }); console.log("shot", prefix, name); };
const step = async (name, f) => { try { await f(); } catch (e) { console.log("step failed", name, e.message); } };
await p.addInitScript((theme) => { try { localStorage.setItem("rig.appearance.v1", JSON.stringify({ theme })); } catch {} }, scheme);
const app = `${origin}/app/?demo`;
const go = async (hash, wait = 5000) => { await p.goto(`${app}${hash}`); await p.waitForTimeout(wait); if (await p.locator(".ai-scrim").count()) { await p.keyboard.press("Escape"); await p.waitForTimeout(400); } };
await step("overview", async () => { await go("#overview", 7000); await shot("01-overview"); await shot("02-logo", { clip: { x: 0, y: 0, width: 260, height: 80 } }); });
await step("pc", async () => { await go("#pc", 7000); await shot("03-pc"); });
await step("board", async () => { await go("#pc/motherboard", 7000); await shot("04-board-slots"); });
await step("board m2", async () => { const d = p.locator(".bu-drive, .bu-cell.is-used").first(); await d.click(); await p.waitForTimeout(1500); await shot("05-board-drive-picked"); });
await step("ram", async () => { await go("#pc/ram", 5000); await shot("06-ram"); });
await step("tune", async () => { await go("#tune", 4000); await shot("07-tune"); await shot("08-tune-full", { fullPage: true }); });
await step("changes", async () => { await go("#changes", 4000); await shot("09-changes"); });
for (const build of ["kraken", "o11", "north", "h5"]) {
  await step(`proto ${build}`, async () => { await p.goto(`${origin}/proto/?build=${build}`); await p.waitForTimeout(7000); await shot(`10-proto-${build}`); });
}
await ctx.close();
await b.close();
