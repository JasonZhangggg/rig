import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
mkdirSync("out", { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const home = JSON.stringify({ v: 1, widgets: [{ id: "storage", kind: "storage", size: "l", hidden: false, style: "bar", opts: { list: true } }] });
for (const [name, port] of [["before", 4173], ["after", 4174]]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, colorScheme: "light" });
  const errs = []; page.on("pageerror", (e) => errs.push(String(e))); page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  await page.addInitScript((h) => { try { localStorage.setItem("rig.dashboard.v1:demo", h); } catch {} }, home);
  const shot = async (file, sel) => { try { await (sel ? page.locator(sel).first().screenshot({ timeout: 8000, path: `out/${name}-${file}.png` }) : page.screenshot({ path: `out/${name}-${file}.png` })); console.log("shot", name, file); } catch (e) { console.log("failed", name, file, e.message); await page.screenshot({ path: `out/${name}-${file}-page.png` }); } };
  const press = async (loc) => { await later(); await loc.first().waitFor({ timeout: 10000 }); await loc.first().evaluate((el) => el.click()); };
  const later = async () => { const b = page.getByRole("button", { name: "Choose later" }); if (await b.count()) { await b.first().click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(400); } };
  await page.goto(`http://localhost:${port}/app/?demo`);
  await page.waitForTimeout(4000);
  await later();
  await shot("home", ".f-store");
  await page.goto(`http://localhost:${port}/app/?demo#pc`);
  await page.waitForTimeout(3000);
  await later();
  await shot("parts", ".parts");
  console.log("parts", name, JSON.stringify(await page.locator(".part-list button").allInnerTexts()), "errors", JSON.stringify(errs));
  try { await press(page.locator(".part-list button", { hasText: "Storage" })); await page.waitForTimeout(2500); } catch (e) { console.log("no storage", e.message); }
  await shot("drives", ".part-detail");
  try { await press(page.getByRole("tab", { name: "Specs" })); await page.waitForTimeout(800); } catch (e) { console.log("no specs", e.message); }
  await shot("specs", ".part-detail");
  await page.goto(`http://localhost:${port}/app/?demo#pc`);
  await page.waitForTimeout(2500);
  await later();
  try { for (let i = 0; i < 4; i++) { await press(page.locator(".part-list button", { hasText: "Motherboard" })); try { await page.getByRole("tab", { name: "Slots" }).waitFor({ timeout: 8000 }); break; } catch { await page.waitForTimeout(3000); } } await page.waitForTimeout(6000); } catch (e) { console.log("no board", e.message); }
  await shot("board", null);
  await shot("slots", ".bu");
  await page.close();
}
await browser.close();
