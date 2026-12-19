// Pictures for review of the Windows settings columns and the 3D view note. Not part of the app.
// Usage: node shots.mjs <origin> <prefix> <scheme>
import { chromium } from "playwright";
const [, , origin, prefix, scheme = "light"] = process.argv;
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

await step("windows", async () => {
  await go("#windows", 6000);
  // x positions down the page: the state's left edge, Details' right edge, the button's right edge.
  const xs = await p.evaluate(() => {
    const rows = [...document.querySelectorAll(".ws-page section:not([aria-labelledby='ws-sets']):not([aria-labelledby='ws-clean']) .rows > li")];
    const r = (el, side) => el ? Math.round(el.getBoundingClientRect()[side]) : null;
    return rows.map((li) => {
      const acts = li.querySelector(".row-acts");
      const btns = acts ? [...acts.children] : [];
      const det = btns.find((x) => x.hasAttribute("aria-expanded"));
      const act = btns.find((x) => !x.hasAttribute("aria-expanded"));
      return { state: r(li.querySelector(".ws-state"), "left"), details: r(det, "right"), action: r(act, "right") };
    });
  });
  const uniq = (k) => [...new Set(xs.map((x) => x[k]).filter((v) => v != null))];
  console.log("MEASURE", prefix, "rows", xs.length, "state x", JSON.stringify(uniq("state")), "details right", JSON.stringify(uniq("details")), "button right", JSON.stringify(uniq("action")));
  const first = p.locator(".ws-page .row-acts > [aria-expanded]").first();
  await first.scrollIntoViewIfNeeded();
  await p.evaluate(() => window.scrollBy(0, -260));
  await p.waitForTimeout(500);
  await shot("01-windows");
  const card = first.locator("xpath=ancestor::section[1]");
  await shot("02-windows-card", { clip: await card.boundingBox().then((bb) => ({ x: bb.x + bb.width * 0.45, y: Math.max(bb.y, 0), width: bb.width * 0.55, height: Math.min(bb.height, 860) })) });
});
await step("case", async () => {
  await go("#pc/case", 9000);
  await shot("03-case");
  const stage = p.getByRole("region", { name: "3D view" }).first();
  const bb = await stage.boundingBox();
  await shot("04-case-stage", { clip: { x: bb.x, y: bb.y, width: Math.min(bb.width, 640), height: Math.min(bb.height, 320) } });
});
await step("pc", async () => { await go("#pc", 9000); await shot("05-pc"); });
await step("overview", async () => { await go("#overview", 8000); await shot("06-overview"); });
await ctx.close();
await b.close();
