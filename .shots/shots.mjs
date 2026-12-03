import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
mkdirSync("out", { recursive: true });
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const home = JSON.stringify({ v: 1, widgets: [{ id: "storage", kind: "storage", size: "l", hidden: false, style: "bar", opts: { list: true } }] });
for (const [name, port] of [["before", 4173], ["after", 4174]]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, colorScheme: "light" });
  await page.addInitScript((h) => { try { localStorage.setItem("rig.dashboard.v1:demo", h); } catch {} }, home);
  const shot = async (file, sel) => { try { await (sel ? page.locator(sel).first().screenshot({ path: `out/${name}-${file}.png` }) : page.screenshot({ path: `out/${name}-${file}.png` })); console.log("shot", name, file); } catch (e) { console.log("failed", name, file, e.message); await page.screenshot({ path: `out/${name}-${file}-page.png` }); } };
  await page.goto(`http://localhost:${port}/app/?demo`);
  await page.waitForTimeout(4000);
  await shot("home", ".f-store");
  await page.goto(`http://localhost:${port}/app/?demo#pc`);
  await page.waitForTimeout(3000);
  try { await page.getByRole("button", { name: /Storage/ }).first().click(); await page.waitForTimeout(2500); } catch (e) { console.log("no storage", e.message); }
  await shot("drives", ".part-detail");
  try { await page.getByRole("tab", { name: "Specs" }).click(); await page.waitForTimeout(800); } catch (e) { console.log("no specs", e.message); }
  await shot("specs", ".part-detail");
  await page.goto(`http://localhost:${port}/app/?demo#pc`);
  await page.waitForTimeout(2500);
  try { await page.getByRole("button", { name: /^Motherboard/ }).first().click(); await page.getByRole("tab", { name: "Slots" }).waitFor(); await page.waitForTimeout(6000); } catch (e) { console.log("no board", e.message); }
  await shot("board", null);
  await shot("slots", ".bu");
  await page.close();
}
await browser.close();
