// The install page's five pictures (apps/web/public/shots), from the demo at 1440×900, scale 1. Not part of the app.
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
  ctx = await b.newContext({ viewport: SIZE, deviceScaleFactor: 1, colorScheme: scheme, ...(video ? { recordVideo: { dir: `${out}/.video`, size: SIZE } } : {}) });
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



// ---- The install page's pictures: home, pc, logs, ask, changes ----
const region = (name) => p.getByRole("region", { name });
const hash = async (h, ms = 2500) => { await p.evaluate((h) => { location.hash = h; }, h); await wait(ms); };
/** Opens Show what runs, waits for Apply to wake up, and presses it. */
async function approve(card) {
  await card.getByRole("button", { name: "Show what runs" }).click({ timeout: 15000 });
  const go = card.getByRole("button", { name: "Apply", exact: true });
  await go.waitFor({ timeout: 10000 });
  for (let i = 0; i < 40 && await go.isDisabled(); i++) await wait(250);
  await go.click();
}
async function send(q) {
  const box = p.getByRole("textbox", { name: "Message" });
  await box.waitFor({ timeout: 15000 });
  await box.fill(q);
  await p.getByRole("button", { name: "Send" }).click();
}
const top = () => p.evaluate(() => { scrollTo(0, 0); document.getElementById("main")?.scrollTo?.(0, 0); });

{
  const { go } = await open("demo-atlas");
  await step("home", async () => {
    await go("#overview", 12000);
    await p.getByText(/Things to look at/i).first().waitFor({ timeout: 15000 });
    await top(); await wait(1500);
    await shot("home");
  });
  await step("pc", async () => {
    await hash("pc", 9000);
    await top(); await wait(1000);
    await shot("pc");
  });
  await step("logs", async () => {
    await hash("logs", 6000);
    await top(); await wait(800);
    await shot("logs-5min");
    await p.getByRole("button", { name: "Day", exact: true }).first().click({ timeout: 5000 }).catch(async () => p.getByRole("tab", { name: "Day", exact: true }).first().click({ timeout: 5000 }));
    await wait(3000);
    await shot("logs-day");
  });
  await step("events", async () => {
    await hash("events", 6000);
    await p.getByText(/crash dumps point at/).first().waitFor({ timeout: 15000 });
    await top(); await wait(800);
    await shot("events");
    await p.getByRole("group", { name: "Show only" }).getByRole("button", { name: /Blue screens/ }).click();
    await wait(1500);
    await shot("events-blue");
  });
}
{
  const { go } = await open("demo-atlas");
  await step("ask-admin", async () => {
    await go("#chat", 8000);
    await send("Which Windows features are on?");
    const card = region("Look with admin rights");
    await card.getByRole("button", { name: "Look" }).click({ timeout: 20000 });
    await p.getByText(/WSL (isn't on yet|is ready to use)/).first().waitFor({ timeout: 20000 });
    await wait(1500);
    await shot("ask-admin");
  });
}
{
  const { go } = await open("demo-atlas");
  await step("ask-watch", async () => {
    await go("#chat", 8000);
    await send("Tell me if my screen goes black again");
    await p.getByText(/I'll watch for/).first().waitFor({ timeout: 20000 });
    await wait(2500);
    await shot("ask-watch");
  });
}
{
  const { go } = await open("demo-atlas");
  await step("ask-loud", async () => {
    await go("#chat", 8000);
    await send("Why is Atlas loud?");
    await p.getByText(/cleaning them takes about five minutes/).first().waitFor({ timeout: 20000 });
    await wait(2500);
    await shot("ask-loud");
  });
}
{
  const { go } = await open("demo-atlas");
  await step("changes", async () => {
    await go("#changes", 8000);
    await top(); await wait(800);
    await shot("changes-seed");
  });
  await step("changes-new", async () => {
    await hash("sleep", 6000);
    const dev = region("Devices that can wake it");
    await dev.getByRole("button", { name: "Stop it waking the PC…" }).first().click({ timeout: 15000 });
    const card = region("Stop Intel(R) Ethernet Controller I225-V waking the PC");
    await card.getByText("Can wake the PC:").waitFor({ timeout: 15000 });
    await approve(card);
    await dev.getByRole("list", { name: "Devices that can wake it" }).getByText("Intel(R) Ethernet Controller I225-V").waitFor({ state: "detached", timeout: 15000 });
    await hash("safety", 6000);
    const bk = p.locator("section.bk");
    await bk.getByRole("button", { name: /^Turn on File History to D:/ }).click({ timeout: 15000 });
    const fh = region("Turn on File History to D:");
    await fh.getByText("File History:").waitFor({ timeout: 15000 });
    await approve(fh);
    await p.getByRole("heading", { level: 2, name: "Your files are backed up" }).waitFor({ timeout: 15000 });
    await hash("changes", 4000);
    await top(); await wait(800);
    await shot("changes-new");
  });
}
await finish();
