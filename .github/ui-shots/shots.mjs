// Pictures for review of claude/bios-help. Not part of the app. Usage: node shots.mjs <origin> <prefix> <light|dark> [video]
// Shared by every feature's shots script: a browser, a context per demo PC, and shot helpers. Not part of the app.
// Usage: node shots.mjs <origin> <prefix> <scheme> [video]
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { renameSync, existsSync } from "node:fs";
const [, , origin, prefix, scheme = "light", mode = ""] = process.argv;
const out = process.env.OUT ?? "shots";
const video = mode === "video";
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
let ctx, p, t0 = 0, cut = 0;
const SIZE = video ? { width: 1280, height: 800 } : { width: 1440, height: 900 };

/** A fresh context and page on one demo PC, in the run's colour scheme. */
async function open(pc, query = "?demo") {
  if (ctx) await ctx.close();
  ctx = await b.newContext({ viewport: SIZE, deviceScaleFactor: video ? 1 : 2, colorScheme: scheme, ...(video ? { recordVideo: { dir: `${out}/.video`, size: SIZE } } : {}) });
  await ctx.addInitScript(([theme, pc]) => { try { localStorage.setItem("rig.appearance.v1", JSON.stringify({ theme })); localStorage.setItem("rig.pc", pc); } catch {} }, [scheme, pc]);
  p = await ctx.newPage();
  t0 = Date.now();
  p.on("pageerror", (e) => console.log("pageerror", e.message));
  p.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log("console", m.type(), m.text().slice(0, 300)); });
  return { go: async (hash, wait = 6000) => {
    await p.goto(`${origin}/app/${query}${hash}`);
    await p.waitForTimeout(wait);
    if (await p.locator(".ai-scrim").count()) { await p.keyboard.press("Escape"); await p.waitForTimeout(400); }
    // Closing the AI picker leaves a toast for a few seconds; wait it out so it isn't in the pictures.
    await p.getByText("No problem. Set up Rig's AI any time").waitFor({ state: "hidden", timeout: 15000 }).catch(() => {});
  } };
}
const page = () => p;
const shot = async (name, opts = {}) => { await p.screenshot({ path: `${out}/${prefix}-${name}.png`, animations: "disabled", ...opts }); console.log("shot", prefix, name); };
/** The element with a margin round it. A tall one gets a taller window for the shot, so an inner scroller (the Ask
 *  panel) shows all of it too; the window goes back after. */
async function crop(name, loc, m = 16, minHeight = 0) {
  const el = loc.first();
  await el.scrollIntoViewIfNeeded();
  await p.waitForTimeout(300);
  let bb = await el.boundingBox();
  if (!bb) throw new Error(`no box for ${name}`);
  const tall = minHeight > 0 || bb.height + 2 * m + 120 > SIZE.height;
  if (tall) {
    await p.setViewportSize({ width: SIZE.width, height: Math.min(4000, Math.max(minHeight, Math.ceil(bb.height + 2 * m + 240))) });
    await p.waitForTimeout(800);
  }
  await el.scrollIntoViewIfNeeded();
  await el.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await p.waitForTimeout(500);
  bb = await el.boundingBox();
  const vp = p.viewportSize();
  const x = Math.max(0, bb.x - m), y = Math.max(0, bb.y - m);
  const clip = { x, y, width: Math.min(bb.width + 2 * m, vp.width - x), height: Math.min(bb.height + 2 * m, vp.height - y) };
  console.log("crop", name, JSON.stringify(clip), "viewport", vp.height);
  await shot(name, { clip });
  if (tall) { await p.setViewportSize(SIZE); await p.waitForTimeout(500); }
}
/** Runs one part; on failure says what was on the page, so the next run can be fixed. */
async function step(name, f) {
  try { await f(); } catch (e) {
    console.log("step failed", prefix, name, e.message.split("\n")[0]);
    try {
      if (!prefix.startsWith("before")) await shot(`fail-${name}`);
      const names = await p.evaluate(() => [...document.querySelectorAll("button,[role=tab],h1,h2,h3,[role=region]")].slice(0, 120).map((el) => `${el.tagName}:${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 60)}`));
      console.log("on page:", names.join(" | "));
    } catch {}
  }
}
const tab = async (name) => { await p.getByRole("tab", { name, exact: true }).first().click(); await p.waitForTimeout(1500); };
const wait = (ms) => p.waitForTimeout(ms);
/** Marks where the video starts being worth watching; everything before is the app loading. */
const mark = () => { cut = (Date.now() - t0) / 1000; console.log("video cut at", cut); };
/** Closes the page; a video is cut to start at the mark and saved as webm and mp4. */
async function done(name = "video") {
  const v = video ? p.video() : null;
  const end = (Date.now() - t0) / 1000;
  await ctx.close(); ctx = null;
  if (v) {
    const raw = await v.path();
    const base = `${out}/${prefix}-${name}`;
    const ss = Math.max(0, cut - 0.3).toFixed(2);
    try {
      console.log("video raw", execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_entries", "stream=nb_read_frames,r_frame_rate", "-of", "csv=p=0", raw]).toString().trim(), "end", end, "cut", cut);
      // Seek after -i: Playwright's webm has no cues, so a seek before it can land at the start. Stop before the close.
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", raw, "-ss", ss, "-t", Math.max(1, end - cut - 1.2).toFixed(2), "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "32", "-an", `${base}.webm`]);
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", `${base}.webm`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", `${base}.mp4`]);
      console.log("video", base, execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", `${base}.webm`]).toString().trim(), "s");
    } catch (e) { console.log("ffmpeg failed, keeping the raw video", e.message); if (existsSync(raw)) renameSync(raw, `${base}.webm`); }
  }
}
const finish = async () => { if (ctx) await ctx.close(); await b.close(); };

// ---- bios-help: the board's BIOS tab on Atlas ----
{
  const { go } = await open("demo-atlas");
  await step("tab", async () => {
    await go("#pc/motherboard", 9000);
    await tab("BIOS");
    // After: wait for the settings and the manual links, which come from a search of the manual.
    await p.getByRole("region", { name: "BIOS", exact: true }).getByText("Secure Boot", { exact: true }).waitFor({ timeout: 8000 }).catch(() => {});
    await p.getByRole("button", { name: /in your manual, page/ }).first().waitFor({ timeout: 8000 }).catch(() => {});
    await p.getByRole("button", { name: "Boot mode in your manual, page 3" }).waitFor({ timeout: 8000 }).catch(() => {});
    await wait(800);
    await p.evaluate(() => scrollTo(0, 0));
    await shot("01-bios-tab", { fullPage: true });
    await crop("02-bios-panel", p.getByRole("tabpanel", { name: "BIOS" }));
  });
  await step("card", async () => crop("03-bios-card", p.getByRole("region", { name: "BIOS", exact: true })));
  await step("tiles", async () => crop("03b-bios-tiles", p.getByRole("list", { name: "BIOS settings at a glance" })));
  await step("restart", async () => crop("04-restart-card", p.getByRole("region", { name: "Restart into BIOS" })));
  await step("restart-read", async () => {
    const card = p.getByRole("region", { name: "Restart into BIOS" });
    await card.getByRole("button", { name: "Restart into BIOS" }).click();
    await card.getByRole("button", { name: "Restart in 1 minute" }).waitFor({ timeout: 15000 });
    await wait(800);
    await crop("05-restart-ready", card);
  });
  await step("manual", async () => {
    await p.getByRole("button", { name: "Virtualization in your manual, page 6" }).click();
    await p.getByRole("textbox", { name: "Page number" }).waitFor({ timeout: 10000 });
    await wait(2500);
    await shot("06-manual-page");
    const again = p.getByRole("button", { name: "Try again" });
    if (await again.count()) { console.log("MANUAL page 6 didn't draw; trying again"); await again.click(); await wait(4000); await shot("06b-manual-page-again"); }
    await p.keyboard.press("Escape");
    await wait(800);
  });
  await step("show-me-how", async () => {
    const { go } = await open("demo-atlas");
    await go("#pc/motherboard", 9000);
    await tab("BIOS");
    const btn = p.getByRole("button", { name: "Show me how: Secure Boot" });
    await btn.waitFor({ timeout: 8000 });
    await btn.click();
    await p.getByText("Set Secure Boot to Enabled.").first().waitFor({ timeout: 20000 });
    await p.locator(".msg.claude").last().getByRole("button", { name: "Restart into BIOS" }).waitFor({ timeout: 15000 });
    await wait(1500);
    await shot("07-show-me-how");
    await crop("08-show-me-how-steps", p.locator(".msg.claude").last(), 20, 2000);
  });
}
// The board manual's pages 2 and 4, on main and on the branch, to see whether page 2 draws.
await step("manual-check", async () => {
  const { go } = await open("demo-atlas");
  await go("#pc/motherboard", 9000);
  await tab("Manual");
  await p.getByText("Front panel header", { exact: true }).first().click({ timeout: 10000 });
  const box = p.getByRole("textbox", { name: "Page number" });
  await box.waitFor({ timeout: 10000 });
  for (const n of ["2", "4"]) {
    await box.fill(n); await box.press("Enter"); await wait(4000);
    console.log("MANUAL", prefix, "page", n, (await p.getByText(/Rig couldn't draw page/).count()) ? "did not draw" : "drew");
    await shot(`09-manual-check-p${n}`);
  }
});
await finish();
