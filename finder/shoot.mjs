import fs from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
const [out, name] = process.argv.slice(2), web = `${process.cwd()}/apps/web/`;
fs.mkdirSync(out, { recursive: true });
const { createServer } = await import(pathToFileURL(createRequire(web).resolve("vite")).href);
const server = await createServer({ root: web, configFile: `${web}vite.config.ts`, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false } });
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}/finder/`;
const browser = await chromium.launch({ channel: "chrome", args: ["--disable-3d-apis"] });
const facts = {};
const open = async (size, { dark = false, touch = false, board = "z370", hash = "#pc" } = {}) => {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1.5, colorScheme: dark ? "dark" : "light", reducedMotion: "reduce", hasTouch: touch, isMobile: touch });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("page error", e.message));
  await page.goto(`${url}?board=${board}${hash}`);
  await page.waitForFunction(() => window.manual && document.querySelector("#main"), null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  return page;
};
const manual = async (page, n = 4) => { await page.evaluate((n) => window.manual(n), n); await page.waitForSelector(".mv-canvas:not(.drawing)", { timeout: 30000 }); await page.waitForTimeout(1500); };
const shot = (page, n) => page.screenshot({ path: `${out}/${name}-${n}.png` });
const step = async (n, f) => { try { await f(); } catch (e) { console.log(`FAILED ${n}: ${e.message.split("\n").slice(0, 3).join(" ")}`); } };
const wide = { width: 1280, height: 860 }, btn = (p) => p.getByRole("button", { name: "Show on your board" });
await step("warm", async () => { const p = await open(wide); await p.context().close(); });
await Promise.all([
  step("light", async () => {
    const p = await open(wide); await manual(p); await shot(p, "manual-light");
    facts.pageTop = await p.evaluate(() => Math.round(document.querySelector(".mv-page").getBoundingClientRect().top - document.querySelector(".mv-tools").getBoundingClientRect().top));
    if (name === "after") {
      await btn(p).click(); await p.waitForTimeout(300); await shot(p, "open-light");
      facts.focus = await p.evaluate(() => document.activeElement?.getAttribute("aria-label"));
      await p.keyboard.type("case fan"); await p.keyboard.press("ArrowDown"); await p.waitForTimeout(200); await shot(p, "typed-light");
      await p.getByRole("combobox", { name: "Find a connector" }).fill(""); await p.getByRole("option", { name: /JCI1/ }).hover(); await p.waitForTimeout(200); await shot(p, "hover-light");
      const plan = await p.locator(".mv-plan-board").boundingBox(); await p.mouse.move(plan.x + plan.width * 218 / 244, plan.y + plan.height * 298 / 305); await p.waitForTimeout(200); await shot(p, "board-hover-light");
      facts.boardHover = await p.getByRole("option", { selected: true }).textContent();
      await p.keyboard.press("Escape"); await p.waitForTimeout(200); facts.afterEscape = { list: await p.locator(".mv-spots").count(), manual: await p.locator(".mv").count(), focus: await p.evaluate(() => document.activeElement?.textContent) };
      // Other layouts, from the same rows: names and codes all in view, and a plain menu.
      await btn(p).click(); await p.addStyleTag({ content: ".dpop{width:760px!important;left:260px!important} .mv-find-board{display:block!important} .mv-plan,.mv-find-board .ps-find{display:none!important} .mv-spots{height:auto!important;columns:3;column-gap:18px} .mv-spots [role=group]{break-inside:avoid}" }); await p.waitForTimeout(300); await shot(p, "layout-all-in-view");
      await p.addStyleTag({ content: ".dpop{width:300px!important;left:auto!important;right:200px} .mv-spots{columns:1;height:340px!important}" }); await p.waitForTimeout(300); await shot(p, "layout-plain-menu");
    }
    await p.context().close();
  }),
  step("dark", async () => {
    const p = await open(wide, { dark: true }); await manual(p); await shot(p, "manual-dark");
    if (name === "after") { await btn(p).click(); await p.keyboard.type("usb"); await p.waitForTimeout(300); await shot(p, "open-dark"); await p.keyboard.press("Enter"); await p.waitForTimeout(1500); await shot(p, "picked-dark"); facts.picked = await p.evaluate(() => document.querySelector(".bu-slot-head b")?.textContent); }
    await p.context().close();
  }),
  step("b650", async () => {
    const p = await open(wide, { board: "b650" }); await manual(p); if (name === "after") { await btn(p).click(); await p.keyboard.type("argb"); await p.waitForTimeout(300); } await shot(p, "b650-light");
    await p.context().close();
  }),
  step("atlas", async () => {
    const p = await open(wide, { board: "atlas" }); await manual(p, 9); if (name === "after") { await btn(p).click(); await p.waitForTimeout(300); } await shot(p, "atlas-few-light");
    await p.context().close();
  }),
]);
await Promise.all([
  step("narrow", async () => {
    const p = await open({ width: 500, height: 760 }); await manual(p); await shot(p, "narrow-manual");
    if (name === "after") { await btn(p).click(); await p.waitForTimeout(400); await shot(p, "narrow-open"); }
    await p.context().close();
  }),
  step("phone", async () => {
    const p = await open({ width: 390, height: 844 }, { touch: true }); await manual(p); await shot(p, "phone-manual");
    if (name === "after") { await btn(p).tap(); await p.waitForTimeout(400); await shot(p, "phone-open"); }
    await p.context().close();
  }),
  step("mid", async () => {
    const p = await open({ width: 640, height: 700 }); await manual(p); await shot(p, "mid-manual");
    if (name === "after") { await btn(p).click(); await p.waitForTimeout(400); await shot(p, "mid-open"); facts.midInside = await p.evaluate(() => { const r = document.querySelector(".dpop").getBoundingClientRect(); return [r.left, r.right, innerWidth, r.bottom, innerHeight].map(Math.round); }); }
    await p.context().close();
  }),
]);
if (name === "before") {
  // Every other page, to look for long rows of codes: how many short all-capital or coded buttons and chips stand in one wrapping box.
  const pages = ["#pc/motherboard", "#pc/cpu", "#pc/gpu", "#pc/ram", "#pc/ssd", "#pc/fans", "#pc/psu", "#pc/network", "#pc/sound", "#pc/screen", "#pc", "#logs", "#devices", "#storage", "#games", "#settings", "#changes", "#tune", "#upgrades", "#windows"], found = {};
  const scan = (p) => p.evaluate(() => [...document.querySelectorAll("#main *")].flatMap((el) => {
    const kids = [...el.children].filter((k) => k.offsetWidth && k.textContent.trim() && k.textContent.trim().length <= 24);
    const s = getComputedStyle(el); if (kids.length < 8 || !/flex|grid|inline|block/.test(s.display)) return [];
    const tops = new Set(kids.map((k) => Math.round(k.getBoundingClientRect().top)));
    if (tops.size < 2 || tops.size > kids.length / 2) return [];
    return [`${el.className || el.tagName} (${kids.length} in ${tops.size} rows): ${kids.slice(0, 14).map((k) => k.textContent.trim()).join(" | ")}`];
  }));
  for (let i = 0; i < pages.length; i += 5) await Promise.all(pages.slice(i, i + 5).map((h) => step(h, async () => {
    const p = await open(wide, { hash: h }); const tabs = p.locator(".part-tabs [role=tab]"); const n = await tabs.count(); found[h] = await scan(p);
    for (let t = 1; t < n; t++) { const label = await tabs.nth(t).textContent(); await tabs.nth(t).click(); await p.waitForTimeout(500); for (const b of await p.locator('.bu-toggle[aria-expanded="false"]').all()) await b.click().catch(() => {}); await p.waitForTimeout(150); found[`${h} ${label}`] = await scan(p); if (h === "#pc/motherboard" || (h === "#pc/gpu" && label === "Ports")) await p.screenshot({ path: `${out}/audit-${h.slice(4)}-${label}.png`, fullPage: true }); }
    await p.screenshot({ path: `${out}/audit${h.replace(/\W/g, "-")}.png` }); await p.context().close();
  })));
  fs.writeFileSync(`${out}/audit.json`, JSON.stringify(found, null, 1));
}
fs.writeFileSync(`${out}/${name}.json`, JSON.stringify(facts, null, 1));
await browser.close(); await server.close(); process.exit(0);
