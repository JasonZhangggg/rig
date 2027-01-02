// node audit.mjs <repo dir> <out dir> <name>: measures how far icons, dots and arrows sit from the middle of the words
// beside them, in the browser Windows' web view is built on, and takes pictures of the cards.
import fs from "node:fs"; import path from "node:path"; import { spawn } from "node:child_process";
import { chromium } from "playwright-core";
const [, , repo, out, name] = process.argv;
fs.mkdirSync(out, { recursive: true });
const port = 5400 + Math.floor(Math.random() * 400);
const srv = spawn("pnpm", ["--filter", "@rig/web", "exec", "vite", "--port", String(port), "--strictPort", "--host", "127.0.0.1"], { cwd: repo, shell: true, stdio: "inherit" });
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/app/`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
const browser = await chromium.launch({ channel: process.env.CHANNEL || undefined, args: ["--disable-3d-apis"] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function ctx({ scale = 1, dark = false, pc = "atlas", size = [1280, 860] } = {}) {
  const c = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: scale, colorScheme: dark ? "dark" : "light", reducedMotion: "reduce" });
  await c.addInitScript(([pc, dark]) => { localStorage.setItem("rig.pc", `demo-${pc}`); localStorage.setItem("rig.ai.later", "1"); if (dark) { try { localStorage.setItem("rig.appearance.v1", JSON.stringify({ theme: "dark" })); } catch { /* none */ } } }, [pc, dark]);
  return c;
}
async function open(c, hash) { const p = await c.newPage(); await p.goto(`${base}/app/?demo${hash}`); await p.evaluate(() => document.fonts.ready); await wait(1500); return p; }

/** In the page: every small drawn icon or dot beside one line of words, and how far its middle is from the words'. */
function measure() {
  const cv = document.createElement("canvas").getContext("2d");
  const seen = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const sig = (e) => { let s = []; for (let x = e, n = 0; x && n < 3; x = x.parentElement, n++) s.unshift(x.tagName.toLowerCase() + (x.getAttribute("class") ? "." + x.getAttribute("class").trim().split(/\s+/).slice(0, 2).join(".") : "")); return s.join(" > "); };
  const line = (t) => { const r = document.createRange(); r.selectNodeContents(t); const rs = [...r.getClientRects()].filter((q) => q.width > 0); if (!rs.length) return null;
    const cs = getComputedStyle(t.parentElement); cv.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const H = cv.measureText("H"), x = cv.measureText("x"), q = rs[0], A = H.fontBoundingBoxAscent, D = H.fontBoundingBoxDescent, baseY = q.top + (q.height - A - D) / 2 + A;
    return { lines: new Set(rs.map((z) => Math.round(z.top))).size, cap: baseY - H.actualBoundingBoxAscent / 2, x: baseY - x.actualBoundingBoxAscent / 2, left: q.left, right: q.right, top: q.top, bottom: rs.at(-1).bottom }; };
  const texts = (e) => { const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); const o = []; for (let n; (n = w.nextNode());) if (n.data.trim() && !n.parentElement.closest("svg, .sr-only, style, script") && seen(n.parentElement)) o.push(n); return o; };
  const marks = [];
  for (const s of document.querySelectorAll("svg")) { const b = s.getBoundingClientRect(); if (!b.width || b.width > 30 || b.height > 30 || !seen(s) || s.parentElement.closest("svg")) continue;
    const rs = [...s.querySelectorAll("path,circle,rect,line,polyline,polygon,ellipse")].map((p) => p.getBoundingClientRect()).filter((r) => r.width || r.height); if (!rs.length) continue;
    marks.push({ e: s, top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)), left: b.left, right: b.right }); }
  for (const s of document.querySelectorAll("i, span, b, em")) { if (s.childNodes.length || !seen(s)) continue; const b = s.getBoundingClientRect(), cs = getComputedStyle(s); if (b.width < 4 || b.height < 4 || b.width > 14 || b.height > 14 || (cs.backgroundColor === "rgba(0, 0, 0, 0)" && cs.borderTopWidth === "0px" && cs.boxShadow === "none")) continue; marks.push({ e: s, top: b.top, bottom: b.bottom, left: b.left, right: b.right }); }
  const rows = [];
  for (const m of marks) { const mid = (m.top + m.bottom) / 2; let row = m.e.parentElement, t = [];
    for (let n = 0; row && n < 4; row = row.parentElement, n++) { t = texts(row).map((n) => ({ n, l: line(n) })).filter((q) => q.l); if (t.length) break; }
    if (!t.length) continue;
    const near = t.filter((q) => q.l.top < m.bottom && q.l.bottom > m.top).sort((a, b) => Math.min(Math.abs(a.l.left - m.right), Math.abs(a.l.right - m.left)) - Math.min(Math.abs(b.l.left - m.right), Math.abs(b.l.right - m.left)))[0];
    if (!near) continue;
    // The middle of a block of several lines is as good a place as the first line.
    const all = t.map((q) => q.l), block = (Math.min(...all.map((l) => l.top)) + Math.max(...all.map((l) => l.bottom))) / 2;
    const one = near.l.lines === 1 && all.every((l) => Math.abs(l.cap - near.l.cap) < 3);
    const lo = Math.min(near.l.cap, near.l.x), hi = Math.max(near.l.cap, near.l.x), off = mid < lo ? mid - lo : mid > hi ? mid - hi : 0;
    const offBlock = one ? Infinity : mid - block;
    rows.push({ sig: sig(m.e), off: +(Math.abs(offBlock) < Math.abs(off) ? offBlock : off).toFixed(2), cap: +(mid - near.l.cap).toFixed(2), one, text: near.n.data.trim().slice(0, 40) }); }
  // Words and marks a stylesheet writes, which a font draws.
  const typed = [];
  for (const e of document.querySelectorAll("body *")) for (const w of ["::before", "::after"]) { const c = getComputedStyle(e, w).content; if (c && /^"[^"]/.test(c) && !/^"[\w\s,.'’]+"/.test(c)) typed.push(`${sig(e)}${w} ${c}`); }
  return { rows, typed: [...new Set(typed)] };
}

/** Where the ink of one thing is: the pixels that change when `hide` is added to the page. In CSS pixels. */
async function ink(page, clip, hide, scale) {
  const a = await page.screenshot({ clip }), tag = await page.addStyleTag({ content: hide }), b = await page.screenshot({ clip });
  await tag.evaluate((t) => t.remove());
  return page.evaluate(async ([a, b, x0, y0, s]) => { const px = async (d) => { const i = new Image(); i.src = `data:image/png;base64,${d}`; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const g = c.getContext("2d"); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height); };
    const p = await px(a), q = await px(b); let t = 1e9, l = 1e9, r = -1, d = -1, wy = 0, w = 0;
    for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) { const k = (y * p.width + x) * 4, v = Math.max(...[0, 1, 2].map((n) => Math.abs(p.data[k + n] - q.data[k + n]))); if (v > 24) { t = Math.min(t, y); d = Math.max(d, y + 1); l = Math.min(l, x); r = Math.max(r, x + 1); wy += v * (y + .5); w += v; } }
    return r < 0 ? null : { top: y0 + t / s, bottom: y0 + d / s, left: x0 + l / s, right: x0 + r / s, mid: y0 + (t + d) / 2 / s, mass: y0 + wy / w / s }; }, [a.toString("base64"), b.toString("base64"), clip.x, clip.y, scale]);
}
// On a multiple of 4, which every scaling here lands on a whole pixel.
const whole = (b, pad = 2) => ({ x: Math.floor((b.x - pad) / 4) * 4, y: Math.floor((b.y - pad) / 4) * 4, width: Math.ceil((b.width + 2 * pad + 4) / 4) * 4, height: Math.ceil((b.height + 2 * pad + 4) / 4) * 4 });
/** The arrow of a row against the capital at the start of its words. */
async function arrowOf(page, loc, arrow, scale) {
  await loc.scrollIntoViewIfNeeded(); const box = await loc.boundingBox(); await loc.evaluate((e) => e.setAttribute("data-m", "")); await page.mouse.move(2, 2);
  const a = await ink(page, whole(box), `[data-m]${arrow}, [data-m] > .row-arrow { visibility: hidden !important; }`, scale);
  const t = await loc.evaluate((e) => { const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let n; do n = w.nextNode(); while (n && !n.data.trim()); const r = document.createRange(); r.selectNodeContents(n); const q = r.getClientRects()[0], cs = getComputedStyle(n.parentElement), g = document.createElement("canvas").getContext("2d"); g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; const H = g.measureText("H"), x = g.measureText("x"), b = q.top + (q.height - H.fontBoundingBoxAscent - H.fontBoundingBoxDescent) / 2 + H.fontBoundingBoxAscent; return { cap: b - H.actualBoundingBoxAscent / 2, x: b - x.actualBoundingBoxAscent / 2, left: q.left, font: cs.fontFamily.slice(0, 30), size: cs.fontSize }; });
  await loc.evaluate((e) => e.removeAttribute("data-m"));
  return { arrow: a, text: t, row: box.y + box.height / 2, belowCap: a && +(a.mid - t.cap).toFixed(2), fromRow: a && +(a.mid - (box.y + box.height / 2)).toFixed(2), gap: a && +(t.left - a.right).toFixed(2) };
}

const result = { name, browser: browser.version(), card: {}, pages: {}, typed: [] };
const openChat = async (c, title) => { const p = await open(c, "#chat"); await p.locator(".chat-past").first().click({ timeout: 8000 }); await p.getByText(title).first().click({ timeout: 5000 }); await p.locator(".step-card").first().waitFor({ timeout: 8000 }); await wait(1200); return p; };
for (const scale of [1, 1.25, 1.5]) for (const dark of [false, true]) {
  const k = `${scale * 100}-${dark ? "dark" : "light"}`, c = await ctx({ scale, dark }), r = (result.card[k] = {});
  try {
    const p = await openChat(c, "Measure the cards"); r.theme = await p.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor, document.fonts.check('13px "IBM Plex Sans Variable"')].join(" "));
    const cards = p.locator(".step-card, .proposal"); r.cards = await cards.count();
    const card = cards.first(); await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: path.join(out, `${name}-card-${k}.png`) });
    r.details = await arrowOf(p, card.locator("summary").first(), "::before", scale);
    const box = async (s) => { const l = card.locator(s).first(); return (await l.count()) ? l.boundingBox() : null; };
    r.boxes = { card: await card.boundingBox(), column: await p.locator(".thread").first().boundingBox(), h3: await box("h3"), tags: await box(".cc-tags"), foot: await box(".proposal-foot"), last: await box(".proposal-foot .btn:last-child"), first: await box(".proposal-foot .btn:first-child") };
    await card.locator("summary").first().click(); await wait(300);
    r.detailsOpen = await arrowOf(p, card.locator("summary").first(), "::before", scale);
    await card.screenshot({ path: path.join(out, `${name}-card-open-${k}.png`) });
    const fold = card.locator(".cc-fold > summary").first(); if (await fold.count()) r.script = await arrowOf(p, fold, "::before", scale);
    r.near = (await p.evaluate(measure)).rows.filter((x) => /cc-|proposal|step-card|btn/.test(x.sig));
  } catch (e) { r.error = String(e).slice(0, 400); for (const q of c.pages()) await q.screenshot({ path: path.join(out, `${name}-failed.png`) }); }
  await c.close();
  const c2 = await ctx({ scale, dark, pc: "comet" });
  try { const p = await open(c2, "#chat"); const s = p.locator(".starter").first(); if (await s.count()) { r.starter = await arrowOf(p, s, "::after", scale); if (r.starter.arrow) { const b = await p.locator(".starters").first().boundingBox(); await p.screenshot({ clip: whole(b, 8), path: path.join(out, `${name}-starters-${k}.png`) }); } } else r.starter = "none"; } catch (e) { r.starterError = String(e).slice(0, 300); }
  await c2.close();
  const c3 = await ctx({ scale, dark });
  try { const p = await open(c3, "#changes"); r.typed = {};
    await p.evaluate(() => { const d = document.createElement("div"); d.id = "m"; d.style.cssText = "position:fixed;inset:40px auto auto 40px;z-index:9999;width:600px;background:var(--surface);padding:20px"; d.innerHTML = '<ol class="bg-crumbs"><li><button type="button">Drive C</button></li><li><button type="button">Users</button></li><li aria-current="page">Downloads</li></ol><ol class="tu-path"><li>Settings</li><li>Display</li></ol><ol class="gm-track"><li class="is-done"><b>Done</b></li><li class="is-bad"><b>Bad</b></li><li class="is-now"><b>Now</b></li></ol>'; document.body.append(d); });
    for (const [n, sel] of [["crumb", ".bg-crumbs li:nth-child(2)"], ["path", ".tu-path li:nth-child(2)"]]) r.typed[n] = await arrowOf(p, p.locator(`#m ${sel}`), "::before", scale);
    for (const n of [1, 2, 3]) { const li = p.locator(`#m .gm-track li:nth-child(${n})`), b = await li.boundingBox(); await li.evaluate((e) => e.setAttribute("data-m", "")); const a = await ink(p, whole({ x: b.x, y: b.y, width: 16, height: 16 }, 0), "[data-m]::before { color: transparent !important; }", scale); await li.evaluate((e) => e.removeAttribute("data-m")); r.typed[`step${n}`] = a && { down: +(a.mid - b.y - 8).toFixed(2), right: +((a.left + a.right) / 2 - b.x - 8).toFixed(2) }; }
    await p.locator("#m").screenshot({ path: path.join(out, `${name}-typed-${k}.png`) });
    await p.goto(`${base}/`); await wait(1500); const q = p.locator(".ip-qa summary").first(); if (await q.count()) { await q.scrollIntoViewIfNeeded(); await wait(1200); r.typed.plus = await arrowOf(p, q, "::after", scale); }
  } catch (e) { r.typedError = String(e).slice(0, 300); }
  await c3.close();
}
// Every page, at 100%, with its tabs pressed.
if (process.env.PAGES) {
  const typed = new Set(), found = new Map(), c = await ctx({});
  const note = (at, m) => { m.typed.forEach((t) => typed.add(`${t}`)); for (const x of m.rows) { const g = found.get(x.sig) ?? { n: 0, worst: 0, offs: new Set() }; g.n++; g.offs.add(x.off); if (Math.abs(x.off) >= Math.abs(g.worst)) Object.assign(g, { worst: x.off, cap: x.cap, text: x.text, at, one: x.one }); found.set(x.sig, g); } };
  const todo = ["overview", "pc", "chat", "changes", "tune", "windows", "upgrades", "games", "history", "logs", "recorded", "events", "running", "manuals", "safety", "devices", "sleep", "apps", "test", "web", "settings", ...["os", "cpu", "gpu", "ram", "board", "ssd", "hdd", "cooler", "psu", "case", "fans", "monitor", "network", "sound"].map((x) => `pc/${x}`)], done = new Set();
  const until = Date.now() + 9 * 60_000;
  await Promise.all([0, 1, 2, 3].map(async () => { while (todo.length && Date.now() < until) { const r = todo.shift(); if (done.has(r)) continue; done.add(r);
    const p = await open(c, `#${r}`);
    try {
      note(r, await p.evaluate(measure));
      for (const h of await p.evaluate(() => [...document.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute("href").slice(1)))) if (h && !done.has(h) && !todo.includes(h) && done.size + todo.length < 90) todo.push(h);
      const tabs = p.locator('main [role="tab"][aria-selected="false"]'), n = Math.min(await tabs.count(), 12);
      const names = []; for (let i = 0; i < n; i++) names.push(await tabs.nth(i).innerText());
      for (const t of names) { try { await p.locator('main [role="tab"]', { hasText: t }).first().click({ timeout: 1500 }); await wait(500); note(`${r} / ${t}`, await p.evaluate(measure)); const h = (await p.evaluate(() => location.hash)).slice(1); done.add(h); } catch { /* moved */ } }
      for (const d of await p.locator('main [aria-expanded="false"]:not([aria-haspopup])').all().then((x) => x.slice(0, 6))) { try { await d.click({ timeout: 800 }); await wait(200); } catch { /* gone */ } }
      note(`${r} / opened`, await p.evaluate(measure));
    } catch (e) { console.log(r, String(e).slice(0, 200)); }
    await p.close();
  } }));
  result.pagesRead = [...done];
  result.pages = Object.fromEntries([...found].map(([k, v]) => [k, { ...v, offs: [...v.offs].slice(0, 8) }]).sort((a, b) => Math.abs(b[1].worst) - Math.abs(a[1].worst)));
  result.typed = [...typed];
  await c.close();
}
fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify(result, null, 1));
await browser.close(); srv.kill(); process.exit(0);
