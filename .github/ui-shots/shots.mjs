// Pictures for review of claude/optane. Not part of the app. Usage: node shots.mjs <origin> <prefix> <light|dark> [video]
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
  return { go: async (hash, wait = 6000) => {
    await p.goto(`${origin}/app/${query}${hash}`);
    await p.waitForTimeout(wait);
    if (await p.locator(".ai-scrim").count()) { await p.keyboard.press("Escape"); await p.waitForTimeout(400); }
  } };
}
const page = () => p;
const shot = async (name, opts = {}) => { await p.screenshot({ path: `${out}/${prefix}-${name}.png`, animations: "disabled", ...opts }); console.log("shot", prefix, name); };
/** The element with a margin round it, from the whole page so a tall one isn't cut by the window. */
async function crop(name, loc, m = 16) {
  await loc.first().scrollIntoViewIfNeeded();
  await p.waitForTimeout(400);
  const bb = await loc.first().boundingBox();
  if (!bb) throw new Error(`no box for ${name}`);
  const { sx, sy, W, H } = await p.evaluate(() => ({ sx: scrollX, sy: scrollY, W: document.documentElement.scrollWidth, H: document.documentElement.scrollHeight }));
  const x = Math.max(0, bb.x + sx - m), y = Math.max(0, bb.y + sy - m);
  const clip = { x, y, width: Math.min(bb.width + 2 * m, W - x), height: Math.min(bb.height + 2 * m, Math.max(H, bb.y + sy + bb.height) - y) };
  console.log("crop", name, JSON.stringify(clip), "scroll", sx, sy);
  await shot(name, { fullPage: true, clip });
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
  await ctx.close(); ctx = null;
  if (v) {
    const raw = await v.path();
    const base = `${out}/${prefix}-${name}`;
    const ss = Math.max(0, cut - 0.3).toFixed(2);
    try {
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", ss, "-i", raw, "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "32", "-an", `${base}.webm`]);
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", `${base}.webm`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", `${base}.mp4`]);
      console.log("video", base, execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", `${base}.webm`]).toString().trim(), "s");
    } catch (e) { console.log("ffmpeg failed, keeping the raw video", e.message); if (existsSync(raw)) renameSync(raw, `${base}.webm`); }
  }
}
const finish = async () => { if (ctx) await ctx.close(); await b.close(); };

// ---- optane: the Optane card on Forge's storage map ----
const card = () => p.getByRole("heading", { level: 3, name: "Intel Optane Memory M10 16 GB" }).locator("xpath=ancestor::li[1]");
{
  const { go } = await open("demo-forge", "?demo&optane");
  await step("storage", async () => {
    await go("#pc/ssd", 9000);
    await tab("Drives");
    await card().waitFor({ timeout: 10000 });
    await wait(800);
    await p.evaluate(() => scrollTo(0, 0));
    await shot("01-storage", { fullPage: true });
    await crop("02-optane-card", card());
  });
  await step("setup", async () => {
    await card().getByRole("button", { name: "Set up acceleration" }).click();
    const warn = p.getByText(/Intel says switching SATA mode from AHCI to RAID stops an installed Windows from starting/).first();
    await warn.waitFor({ timeout: 25000 });
    await p.getByText(/pick Crucial MX500 500 GB \(D:\) and restart/).first().waitFor({ timeout: 25000 });
    await p.getByRole("button", { name: "Restart into firmware setup" }).first().waitFor({ timeout: 15000 });
    await wait(1500);
    await shot("03-setup-chat");
    await crop("04-setup-steps", warn.locator("xpath=ancestor::ol[1]"), 24);
  });
}
{
  const { go } = await open("demo-forge", "?demo&optane");
  await step("extra-drive", async () => {
    await go("#pc/ssd", 9000);
    await tab("Drives");
    await card().getByRole("button", { name: "Use it as a small extra drive" }).click({ timeout: 10000 });
    const s = p.getByText("Find Disk 1, about 13 GB, marked Unallocated. If Windows asks to initialize it, choose GPT.").first();
    await s.waitFor({ timeout: 25000 });
    await wait(1500);
    await crop("05-extra-drive-steps", s.locator("xpath=ancestor::ol[1]"), 24);
  });
}
await finish();
