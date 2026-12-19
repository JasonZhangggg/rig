// Records Rig's start screen in Edge (the same engine as the desktop app's WebView2) and logs when the page's thread was
// busy, when the fan finished and when the app showed. Temporary: for checking the start-screen fix on Windows.
import { chromium } from "playwright";
const [url, out, label] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "msedge", headless: false });
const ctx = await browser.newContext({ viewport: { width: 900, height: 600 }, recordVideo: { dir: out, size: { width: 900, height: 600 } } });
await ctx.addInitScript(() => {
  const w = window;
  w.__log = [];
  const note = (what) => w.__log.push([Math.round(performance.now()), what]);
  new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__log.push([Math.round(e.startTime), `busy ${Math.round(e.duration)} ms`]); }).observe({ type: "longtask", buffered: true });
  const seen = new Set();
  const look = () => {
    const sel = { "fan overlay": ".fan-overlay", "fan finishing": ".fan-overlay.fan-finishing, .splash-finish", "fan fading": ".fan-out, .splash-out", "splash": ".splash[role=status]", "app": ".fp-side, .shell-fpanel" };
    for (const [k, s] of Object.entries(sel)) {
      const on = !!document.querySelector(s);
      if (on && !seen.has(k)) { seen.add(k); note(`${k} shows`); }
      if (!on && seen.has(k)) { seen.delete(k); note(`${k} gone`); }
    }
  };
  new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
});
const page = await ctx.newPage();
const t0 = Date.now();
await page.goto(url);
await page.waitForTimeout(13000);
const log = await page.evaluate(() => window.__log.sort((a, b) => a[0] - b[0]));
console.log(`== ${label}`);
for (const [t, what] of log) console.log(`${String(t).padStart(6)} ms  ${what}`);
await ctx.close();
await browser.close();
