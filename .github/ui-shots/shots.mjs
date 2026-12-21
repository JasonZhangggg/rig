// Pictures for review of claude/ask-sees-more. Not part of the app. Usage: node shots.mjs <origin> <prefix> <light|dark> [video]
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


// ---- ask-sees-more: pictures and files in Ask, Look with admin rights, watches and check back ----
const region = (name) => p.getByRole("region", { name });
const before = prefix.startsWith("before");
const LOG = ["12:00:01 Starting Cyberpunk2077.exe 2.12", "12:00:04 Loading textures (high)", "12:00:06 Shader cache: 412 entries", "12:03:51 ERROR: Access violation in d3d12core.dll at 0x00007FF6A1B2C3D4", "12:03:51 Writing crash dump", "12:03:52 Shutting down"].join("\n");
async function ask(q) {
  const box = p.getByRole("textbox", { name: "Message" });
  await box.waitFor({ timeout: 15000 });
  await box.fill(q);
  await box.press("Enter");
}
/** Attaches a crash log and a screenshot of the page itself, picked in the file dialog. */
async function attach() {
  const png = await p.screenshot({ clip: { x: 0, y: 0, width: 640, height: 400 } });
  await p.locator('input[type="file"]').setInputFiles([
    { name: "crash.log", mimeType: "text/plain", buffer: Buffer.from(LOG) },
    { name: "Screenshot 2026-12-21 120352.png", mimeType: "image/png", buffer: png },
  ]);
  await p.getByRole("list", { name: "Attached to your question" }).getByRole("listitem").nth(1).waitFor({ timeout: 15000 });
}

if (video) {
  const { go } = await open("demo-atlas");
  await step("video", async () => {
    await go("#chat", 8000);
    mark();
    await wait(1200);
    await attach();
    await wait(1500);
    await p.getByRole("textbox", { name: "Message" }).pressSequentially("Why does my game crash?", { delay: 40 });
    await wait(600);
    await p.getByRole("button", { name: "Send" }).click();
    await p.getByText(/ERROR: Access violation in d3d12core/).last().waitFor({ timeout: 30000 });
    await wait(2500);
    await ask("Which Windows features are on?");
    const card = region("Look with admin rights");
    await card.getByRole("button", { name: "Look" }).waitFor({ timeout: 30000 });
    await wait(2000);
    await card.getByRole("button", { name: "Look" }).click();
    await p.getByText(/WSL isn't on yet/).waitFor({ timeout: 30000 });
    await wait(2000);
    await ask("Tell me if my screen goes black again");
    await region("Watching for graphics driver resets").waitFor({ timeout: 30000 });
    await wait(3000);
  });
  await done("ask-video");
} else {
  const { go } = await open("demo-atlas");
  await step("composer", async () => {
    await go("#chat", 8000);
    if (before) { await crop("01-composer", p.locator("form.chat-composer"), 24); return; }
    await attach();
    await p.getByRole("textbox", { name: "Message" }).fill("Why does my game crash?");
    await wait(600);
    await crop("01-composer", p.locator("form.chat-composer"), 24);
  });
  if (!before) {
    await step("attached-answer", async () => {
      await p.getByRole("button", { name: "Send" }).click();
      await p.locator(".msg.claude .sources").last().getByText("crash.log").waitFor({ timeout: 30000 });
      await wait(1200);
      await shot("02-attached-chat");
      await crop("03-attached-question", p.locator(".msg.you").last());
      await crop("04-attached-answer", p.locator(".msg.claude").last());
    });
    await step("admin-read", async () => {
      await ask("Which Windows features are on?");
      const card = region("Look with admin rights");
      await card.getByRole("button", { name: "Look" }).waitFor({ timeout: 30000 });
      await wait(800);
      await crop("05-admin-card", card);
      await card.getByText("Show what runs").click();
      await wait(500);
      await crop("06-admin-card-script", card);
      await card.getByRole("button", { name: "Look" }).click();
      await p.getByText(/WSL isn't on yet/).waitFor({ timeout: 30000 });
      await wait(1000);
      await crop("07-admin-answer", p.locator(".msg.claude").last());
    });
    await step("watch", async () => {
      await ask("Tell me if my screen goes black again");
      const card = region("Watching for graphics driver resets");
      await card.waitFor({ timeout: 30000 });
      await wait(1200);
      await crop("08-watch-card", p.locator(".msg.claude").last());
      await ask("Check back in a week to see if the fix worked");
      await p.getByRole("region", { name: /^Check back / }).waitFor({ timeout: 30000 });
      await wait(1200);
      await crop("09-check-back-card", p.locator(".msg.claude").last());
    });
    await step("checked-back", async () => {
      await p.getByRole("button", { name: "Past chats" }).click();
      await p.getByRole("dialog", { name: "Past chats" }).getByText("Why did my PC restart by itself?").click();
      const card = region("Rig checked back");
      await card.waitFor({ timeout: 30000 });
      await wait(1200);
      await crop("10-checked-back", p.locator(".msg.claude").last());
    });
  }
}
await finish();
