// Throwaway: full-page shots of Rig's demo routes. Usage: node shoot-routes.mjs <baseUrl> <outDir> <tag> <width> <scale> route...
// A route is "name=hash" or "name=hash|click text" to click a button after loading.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const [base, out, tag, width, scale, ...routes] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const log = [];
for (const spec of routes) {
  const [name, rest] = spec.split("=");
  const [hash, click0] = rest.split("|");
  const click = click0?.replace(/_/g, " ");
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--enable-unsafe-swiftshader"] });
  try {
    const ctx = await browser.newContext({ viewport: { width: +width, height: +width < 600 ? 844 : 900 }, deviceScaleFactor: +scale });
    const p = await ctx.newPage();
    if (hash.startsWith("pc:")) { await p.addInitScript((id) => localStorage.setItem("rig.pc", id), hash.slice(3).split("#")[0]); }
    const h = hash.startsWith("pc:") ? hash.slice(3).split("#")[1] : hash;
    await p.goto(`${base}/app/?demo#${h}`);
    await p.waitForTimeout(6000);
    if (click) { await p.getByRole("button", { name: new RegExp(click) }).first().click({ timeout: 15000 }); await p.waitForTimeout(3000); }
    await p.screenshot({ path: `${out}/${tag}-${name}.png`, fullPage: true, timeout: 90000 });
    log.push(`ok ${tag}-${name}`);
    await ctx.close();
  } catch (e) { log.push(`FAIL ${tag}-${name}: ${String(e.message).split("\n")[0]}`); }
  await browser.close();
}
writeFileSync(`${out}/log-${tag}.txt`, log.join("\n"));
console.log(log.join("\n"));
