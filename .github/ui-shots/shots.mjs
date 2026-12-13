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
await step("customize", async () => {
  await go("#pc", 6000);
  const btn = p.getByRole("button", { name: "Customize" });
  const bb = await btn.boundingBox();
  console.log("customize button", JSON.stringify(bb), "top element:", await p.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName}.${e.className}` : null; }, [bb.x + bb.width / 2, bb.y + bb.height / 2]));
  await btn.click(); await p.waitForTimeout(800);
  const panel = p.getByRole("dialog", { name: "Customize" });
  console.log("panel count", await panel.count());
  if (await panel.count()) {
    const pb = await panel.boundingBox();
    console.log("panel box", JSON.stringify(pb), "top element:", await p.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName}.${e.className}` : null; }, [pb.x + pb.width / 2, pb.y + pb.height / 2]),
      "styles", await panel.evaluate((e) => { const s = getComputedStyle(e); return [s.position, s.zIndex, s.opacity, s.visibility, s.display].join(" "); }));
  }
  await shot("10-customize");
  await p.keyboard.press("Escape"); await p.waitForTimeout(400);
  const pen = p.getByRole("button", { name: /^Rename/ });
  if (await pen.count()) { await shot("12-rename-pencil", { clip: { x: 220, y: 20, width: 700, height: 140 } }); await pen.click(); await p.waitForTimeout(400); await p.keyboard.type("Desk rig"); await shot("13-renaming", { clip: { x: 220, y: 20, width: 700, height: 140 } }); }
});
await step("tune", async () => { await go("#tune", 4000); await shot("07-tune"); await shot("08-tune-full", { fullPage: true }); });
await step("changes", async () => { await go("#changes", 4000); await shot("09-changes"); });
await p.setViewportSize({ width: 900, height: 640 });
for (const build of ["kraken", "front240", "north", "h5"]) {
  await step(`proto ${build}`, async () => { await p.goto(`${origin}/proto/?build=${build}`, { timeout: 60000 }); await p.waitForTimeout(6000); await shot(`11-proto-${build}`, { timeout: 90000, animations: "disabled" }); });
}
await ctx.close();
await b.close();
