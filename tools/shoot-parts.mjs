// Throwaway: the Logs parts list at desktop and phone width. Usage: node shoot-parts.mjs <baseUrl> <outDir> <tag>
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
    await p.goto(`${base}/app/?demo#logs`);
    const parts = p.locator("section.lp-parts");
    await parts.waitFor({ timeout: 60000 });
    await p.waitForTimeout(2500);
    await parts.scrollIntoViewIfNeeded();
    await p.waitForTimeout(600);
    await parts.screenshot({ path: `${out}/${tag}-${name}.png`, timeout: 60000 });
    log.push(`ok ${tag}-${name}`);
    await ctx.close();
  } catch (e) { log.push(`FAIL ${tag}-${name}: ${String(e.message).split("\n")[0]}`); }
}
await browser.close();
writeFileSync(`${out}/log-${tag}.txt`, log.join("\n"));
console.log(log.join("\n"));
