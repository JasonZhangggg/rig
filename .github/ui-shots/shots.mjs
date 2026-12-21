// Pictures for review of claude/restart-plans. Not part of the app. Usage: node shots.mjs <origin> <prefix> <light|dark> [video]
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

/** Like done(), but keeps two stretches of the video and joins them: the wait for the demo's restart is cut out. */
async function doneTwo(name, a, b2) {
  const v = video ? p.video() : null;
  await ctx.close(); ctx = null;
  if (!v) return;
  const raw = await v.path();
  const base = `${out}/${prefix}-${name}`;
  try {
    const f = `[0:v]trim=start=${a[0].toFixed(2)}:end=${a[1].toFixed(2)},setpts=PTS-STARTPTS[a];[0:v]trim=start=${b2[0].toFixed(2)}:end=${b2[1].toFixed(2)},setpts=PTS-STARTPTS[b];[a][b]concat=n=2:v=1:a=0[v]`;
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", raw, "-filter_complex", f, "-map", "[v]", "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "32", "-an", `${base}.webm`]);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", `${base}.webm`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", `${base}.mp4`]);
    console.log("video", base, execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", `${base}.webm`]).toString().trim(), "s");
  } catch (e) { console.log("ffmpeg failed, keeping the raw video", e.message); if (existsSync(raw)) renameSync(raw, `${base}.webm`); }
}
const now = () => (Date.now() - t0) / 1000;

// ---- restart-plans: a plan from Ask, with a restart and a check ----
const QUESTION = "My games stutter. Can you fix it?";
const plan = () => p.getByRole("region", { name: "Plan: Fix stutter in games" });
const stepAt = (n) => plan().locator("li.plan-step").nth(n);
async function ask(q = QUESTION) {
  await p.getByRole("button", { name: "New chat" }).first().click({ timeout: 10000 }).catch(() => {});
  const box = p.getByRole("textbox", { name: "Message" });
  await box.waitFor({ timeout: 10000 });
  await box.fill(q);
  await box.press("Enter");
}
async function applyStep(n) {
  await stepAt(n).getByRole("button", { name: "Apply", exact: true }).click({ timeout: 15000 });
  await p.waitForFunction((k) => document.querySelectorAll("li.plan-step")[k]?.classList.contains("is-done"), n, { timeout: 15000 });
}
async function restart(before) {
  const box = stepAt(2).getByRole("textbox");
  await box.waitFor({ timeout: 15000 });
  if (before) await before();
  await box.fill("restart");
  await stepAt(2).getByRole("button", { name: "Apply", exact: true }).click();
  await stepAt(2).getByRole("timer").waitFor({ timeout: 20000 });
}
const before = prefix.startsWith("before");
if (video) {
  const { go } = await open("demo-atlas", "?demo&stutter");
  let a = [0, 0], b2 = [0, 0];
  await step("video", async () => {
    await go("#chat", 9000);
    mark();
    await ask();
    await plan().waitFor({ timeout: 20000 });
    await wait(3500);
    await applyStep(0);
    await wait(1800);
    await applyStep(1);
    await wait(1500);
    await stepAt(2).scrollIntoViewIfNeeded();
    await restart(() => wait(2500));
    await wait(3500);
    a = [Math.max(0, cut - 0.3), now()];
    await plan().getByText(/^Back after the restart/).waitFor({ timeout: 90000 });
    const back = now();
    await plan().getByText("Done", { exact: true }).first().waitFor({ timeout: 20000 });
    await stepAt(3).scrollIntoViewIfNeeded();
    await wait(4000);
    b2 = [Math.max(0, back - 1.2), now()];
  });
  await doneTwo("plan-video", a, b2);
} else if (before) {
  const { go } = await open("demo-atlas", "?demo&stutter");
  await step("before-answer", async () => {
    await go("#chat", 9000);
    await ask();
    await wait(9000);
    await shot("01-stutter-answer");
  });
} else {
  {
    const { go } = await open("demo-atlas", "?demo&stutter");
    await step("plan", async () => {
      await go("#chat", 9000);
      await ask();
      await plan().waitFor({ timeout: 20000 });
      await wait(2500);
      await shot("01-chat");
      await crop("02-plan-card", plan());
    });
    await step("steps", async () => {
      await applyStep(0);
      await wait(800);
      await crop("03-first-done", plan());
      await applyStep(1);
      await stepAt(2).getByRole("textbox").waitFor({ timeout: 15000 });
      await wait(800);
      await crop("04-restart-card", plan(), 16, 1400);
      await restart();
      await wait(2200);
      await crop("05-restarting", plan(), 16, 1200);
    });
    await step("after", async () => {
      await plan().getByText(/^Back after the restart/).waitFor({ timeout: 90000 });
      await plan().locator(".plan-check td", { hasText: "High performance" }).first().waitFor({ timeout: 20000 });
      await wait(1200);
      await crop("06-after-restart", plan());
      await crop("07-check", stepAt(3), 12);
      await plan().getByRole("button", { name: "Undo the plan" }).click({ timeout: 10000 });
      await plan().getByText("Undone", { exact: true }).first().waitFor({ timeout: 15000 });
      // The toast that says so is gone before the picture.
      await p.getByText("Undone: every step of the plan that could be put back.").waitFor({ state: "hidden", timeout: 15000 }).catch(() => {});
      await wait(800);
      await crop("08-undone", plan());
    });
  }
  {
    const { go } = await open("demo-atlas", "?demo&stutter");
    await step("together", async () => {
      await go("#chat", 9000);
      await ask();
      await plan().waitFor({ timeout: 20000 });
      await wait(1500);
      await plan().getByRole("radio", { name: "Green and amber together" }).click();
      await plan().getByRole("button", { name: "Read 2 steps" }).click({ timeout: 10000 });
      await plan().getByRole("button", { name: "Approve 2 steps" }).waitFor({ timeout: 15000 });
      await wait(800);
      await crop("09-together", plan());
      await plan().getByRole("button", { name: "Approve 2 steps" }).click();
      await stepAt(2).getByRole("textbox").waitFor({ timeout: 15000 });
      await wait(800);
      await crop("10-together-stops-at-red", plan(), 16, 1400);
    });
  }
}
await finish();
