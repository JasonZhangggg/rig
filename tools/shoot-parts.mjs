// Throwaway: My PC's board and card close-ups and the Manuals tab on many real parts, as Windows names them.
// Usage: node shoot-parts.mjs <baseUrl> <outDir> <tag>
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const [base, out, tag] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const board = (manufacturer, product) => ({ board: { manufacturer, product } });
const card = (name, vendor, subsysVendor) => ({ noPicks: true, gpus: [{ name, vendor, subsysVendor, integrated: false }] });
const cases = [
  ["board-gigabyte-b650i-itx", board("Gigabyte Technology Co., Ltd.", "B650I AORUS ULTRA"), "Motherboard"],
  ["board-msi-z790i-itx", board("Micro-Star International Co., Ltd.", "MPG Z790I EDGE WIFI (MS-7D29)"), "Motherboard"],
  ["board-msi-tomahawk-ms7d75", board("Micro-Star International Co., Ltd.", "MAG B650 TOMAHAWK WIFI (MS-7D75)"), "Motherboard"],
  ["board-biostar-b650mt-matx", board("BIOSTAR Group", "B650MT-E PRO"), "Motherboard"],
  ["board-asus-x870i-itx", board("ASUSTeK COMPUTER INC.", "ROG STRIX X870-I GAMING WIFI"), "Motherboard"],
  ["board-asrock-b650m-matx", board("ASRock", "B650M Pro RS WiFi"), "Motherboard"],
  ["board-asus-b650a-atx", board("ASUSTeK COMPUTER INC.", "ROG STRIX B650-A GAMING WIFI"), "Motherboard"],
  ["card-arc-b580", card("Intel(R) Arc(TM) B580 Graphics", "intel", "8086"), "Graphics card"],
  ["card-rtx-5090", card("NVIDIA GeForce RTX 5090", "nvidia", "1043"), "Graphics card"],
  ["card-rtx-4090", card("NVIDIA GeForce RTX 4090", "nvidia", "1043"), "Graphics card"],
  ["card-rx-7900xtx", card("AMD Radeon RX 7900 XTX", "amd", "1002"), "Graphics card"],
  ["card-gtx-1650", card("NVIDIA GeForce GTX 1650", "nvidia", "1043"), "Graphics card"],
  ["manuals-arc-b580", card("Intel(R) Arc(TM) B580 Graphics", "intel", "8086"), "manuals"],
  ["manuals-780m-only", { noPicks: true, cpu: { name: "AMD Ryzen 7 8700G w/ Radeon 780M Graphics" }, gpus: [{ name: "AMD Radeon(TM) 780M Graphics", vendor: "amd", integrated: true }], displaysOn: "AMD Radeon(TM) 780M Graphics" }, "manuals"],
  ["manuals-asus-b650a-find", board("ASUSTeK COMPUTER INC.", "ROG STRIX B650-A GAMING WIFI"), "find"],
  ["home-780m-only", { noPicks: true, cpu: { name: "AMD Ryzen 7 8700G w/ Radeon 780M Graphics" }, gpus: [{ name: "AMD Radeon(TM) 780M Graphics", vendor: "amd", integrated: true }], displaysOn: "AMD Radeon(TM) 780M Graphics" }, "pc"],
];
const log = [];
const browser = await chromium.launch({ args: ["--use-gl=angle", "--enable-unsafe-swiftshader"] });
for (const [id, inv, what] of cases) {
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
  p.on("pageerror", (e) => errors.push("pageerror " + String(e.message).slice(0, 200)));
  try {
    const hash = what === "manuals" || what === "find" ? "manuals" : "pc";
    await p.goto(`${base}/app/?demo&inv=${encodeURIComponent(JSON.stringify(inv))}#${hash}`);
    if (what === "Motherboard" || what === "Graphics card") {
      const b = p.getByRole("button", { name: new RegExp(`^${what}`) }).first();
      await b.waitFor({ timeout: 60000 });
      await p.waitForTimeout(1500);
      await b.click();
      const ask = p.getByRole("dialog", { name: /^Which .* is it\?$/ });
      await Promise.race([p.getByRole("tab", { name: what === "Motherboard" ? "Slots" : "Ports" }).waitFor({ timeout: 60000 }), ask.waitFor({ timeout: 60000 })]);
      await p.waitForTimeout(6000);
      if (await ask.count()) { await p.screenshot({ path: `${out}/${tag}-${id}-ask.png` }); await ask.getByRole("button", { name: "I'm not sure" }).click(); await p.waitForTimeout(6000); }
    } else if (what === "pc") {
      await p.getByRole("button", { name: /^Motherboard/ }).first().waitFor({ timeout: 60000 });
      await p.waitForTimeout(6000);
    } else {
      await p.getByRole("heading", { level: 2, name: "Drivers and BIOS" }).waitFor({ timeout: 60000 });
      await p.waitForTimeout(1500);
      if (what === "find") {
        const mb = p.getByRole("article", { name: /^Motherboard:/ });
        await mb.getByRole("button", { name: "Find manual" }).first().click();
        await p.waitForTimeout(8000);
      }
    }
    await p.screenshot({ path: `${out}/${tag}-${id}.png` });
    const rows = what === "manuals" || what === "find" ? (await p.getByRole("article").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").slice(0, 140)).join(" || ") : "";
    log.push(`ok ${tag} ${id} errors=${errors.length}${errors.length ? " " + errors.join(" | ") : ""}${rows ? " ROWS " + rows : ""}`);
  } catch (e) {
    try { await p.screenshot({ path: `${out}/${tag}-${id}-FAIL.png` }); } catch {}
    log.push(`FAIL ${tag} ${id}: ${String(e.message).split("\n")[0]} errors=${errors.join(" | ")}`);
  }
  await ctx.close();
}
await browser.close();
writeFileSync(`${out}/log-${tag}.txt`, log.join("\n"));
console.log(log.join("\n"));
