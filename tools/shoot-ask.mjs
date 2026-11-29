// Throwaway: Ask while Rig works and after it answers, at desktop and phone width. Usage: node shoot-ask.mjs <baseUrl> <outDir> <tag>
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const [base, out, tag] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const log = [];
const browser = await chromium.launch({ args: ["--use-gl=angle", "--enable-unsafe-swiftshader"] });
for (const [name, vp, scale] of [["desktop", { width: 1440, height: 900 }, 1], ["phone", { width: 390, height: 844 }, 2]]) {
  try {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: scale });
    const p = await ctx.newPage();
    await p.goto(`${base}/app/?demo#chat`);
    const box = p.getByRole("textbox", { name: "Message" });
    await box.waitFor({ timeout: 60000 });
    await p.waitForTimeout(2500);
    await box.fill("Why is my PC so loud?");
    await box.press("Enter");
    await p.waitForTimeout(1900);
    await p.screenshot({ path: `${out}/${tag}-${name}-working.png` });
    await p.getByRole("button", { name: "Send" }).waitFor({ timeout: 30000 });
    await p.waitForTimeout(800);
    await p.screenshot({ path: `${out}/${tag}-${name}-done.png` });
    const record = p.getByText(/^What Rig did \(\d+\)$/);
    if (await record.count()) {
      await record.first().click();
      await p.waitForTimeout(500);
      await p.locator(".msg.claude").last().scrollIntoViewIfNeeded();
      await p.screenshot({ path: `${out}/${tag}-${name}-open.png` });
    }
    log.push(`ok ${tag}-${name}`);
    await ctx.close();
  } catch (e) { log.push(`FAIL ${tag}-${name}: ${String(e.message).split("\n")[0]}`); }
}
await browser.close();
writeFileSync(`${out}/log-${tag}.txt`, log.join("\n"));
console.log(log.join("\n"));
