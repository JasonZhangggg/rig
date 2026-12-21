// Pictures for review of claude/screens-games-input. Not part of the app. Usage: node shots.mjs <origin> <prefix> <light|dark> [video]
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


// ---- screens-games-input: Ready for games, Screens on the Devices tab, Keyboard and mouse on Windows settings ----
const region = (name) => p.getByRole("region", { name });
/** Opens Show what runs, waits for Apply to wake up, and presses it. */
async function approve(card, before) {
  await card.getByRole("button", { name: "Show what runs" }).click({ timeout: 15000 });
  const go = card.getByRole("button", { name: /^(Apply|Turn on|Turn off)$/ });
  await go.first().waitFor({ timeout: 10000 });
  for (let i = 0; i < 40 && await go.first().isDisabled(); i++) await wait(250);
  if (before) await before();
  await go.first().click();
}
const before = prefix.startsWith("before");
const ready = () => p.locator("section.gr");
const screensSec = () => p.getByRole("region", { name: "Screens", exact: true });
const km = () => p.getByRole("region", { name: /^Keyboard and mouse/ });
const rowOf = (name) => ready().locator("li.gr-row").filter({ has: p.locator(".gr-name b", { hasText: new RegExp(`^${name}$`) }) });

if (video) {
  {
    const { go } = await open("demo-atlas");
    await step("screens-video", async () => {
      await go("#devices", 9000);
      const s = screensSec();
      await s.getByRole("group", { name: "Where your screens sit" }).waitFor({ timeout: 15000 });
      await s.scrollIntoViewIfNeeded();
      await p.evaluate(() => scrollBy(0, 120));
      mark();
      await wait(2200);
      await s.getByRole("combobox", { name: "Refresh rate for LG 27GP850" }).selectOption("165");
      const card = region("Sets LG 27GP850 to 2560 × 1440 at 165 Hz");
      await card.getByText("2560 × 1440 at 60 Hz").first().waitFor({ timeout: 15000 });
      await card.scrollIntoViewIfNeeded();
      await wait(2000);
      await approve(card, () => wait(1200));
      const keep = s.getByRole("alertdialog", { name: "Keep these settings?" });
      await keep.waitFor({ timeout: 15000 });
      await keep.scrollIntoViewIfNeeded();
      await wait(4500);
      await keep.getByRole("button", { name: "Keep" }).click();
      await s.getByText("Kept. Undo still puts it back.").waitFor({ timeout: 10000 });
      await wait(2500);
    });
    await done("screens-video");
  }
  {
    const { go } = await open("demo-atlas");
    await step("revert-video", async () => {
      await go("#devices", 9000);
      const s = screensSec();
      await s.getByRole("group", { name: "LG 27GP850 settings" }).waitFor({ timeout: 15000 });
      await s.scrollIntoViewIfNeeded();
      await p.evaluate(() => scrollBy(0, 160));
      mark();
      await wait(1800);
      await s.getByRole("group", { name: "LG 27GP850 settings" }).getByRole("button", { name: "Turn on" }).click();
      const card = region("Turns HDR on on LG 27GP850");
      await card.getByText("LG 27GP850 HDR").first().waitFor({ timeout: 15000 });
      await card.scrollIntoViewIfNeeded();
      await wait(1500);
      await approve(card, () => wait(800));
      const keep = s.getByRole("alertdialog", { name: "Keep these settings?" });
      await keep.waitFor({ timeout: 15000 });
      await keep.scrollIntoViewIfNeeded();
      await keep.waitFor({ state: "detached", timeout: 25000 });
      await wait(3000);
    });
    await done("revert-video");
  }
  {
    const { go } = await open("demo-atlas");
    await step("games-video", async () => {
      await go("#games", 9000);
      await ready().getByRole("heading", { name: "Ready for games: 2 of 7" }).waitFor({ timeout: 15000 });
      mark();
      await wait(2500);
      await rowOf("Variable refresh rate").getByRole("button", { name: "Change" }).click();
      const card = region(/Variable refresh rate/);
      await card.getByText("Not set (Windows decides)").first().waitFor({ timeout: 15000 });
      await wait(2000);
      await approve(card, () => wait(1200));
      await ready().getByRole("heading", { name: "Ready for games: 3 of 7" }).waitFor({ timeout: 15000 });
      await ready().scrollIntoViewIfNeeded();
      await p.evaluate(() => scrollTo(0, 0));
      await wait(3000);
    });
    await done("games-video");
  }
} else {
  {
    const { go } = await open("demo-atlas");
    await step("games", async () => {
      await go("#games", 9000);
      if (!before) await ready().getByRole("heading", { name: "Ready for games: 2 of 7" }).waitFor({ timeout: 15000 });
      await wait(800);
      await p.evaluate(() => scrollTo(0, 0));
      await shot("01-games", { fullPage: true });
    });
    if (!before) {
      await step("ready", async () => {
        await crop("02-ready", ready());
        await rowOf("Variable refresh rate").getByRole("button", { name: "Change" }).click();
        const card = region(/Variable refresh rate/);
        await card.getByText("Not set (Windows decides)").first().waitFor({ timeout: 15000 });
        await wait(600);
        await crop("03-vrr-card", card);
        await approve(card);
        await ready().getByRole("heading", { name: "Ready for games: 3 of 7" }).waitFor({ timeout: 15000 });
        await wait(800);
        await crop("04-ready-after", ready());
      });
      await step("hags-card", async () => {
        await rowOf("Hardware-accelerated GPU scheduling").getByRole("button", { name: "Change" }).click();
        const card = region(/GPU scheduling/);
        await card.getByText(/restart/i).first().waitFor({ timeout: 15000 });
        await wait(800);
        await crop("05-hags-card", card);
      });
    }
  }
  if (!before) {
    const { go } = await open("demo-pebble");
    await step("pebble-ready", async () => {
      await go("#games", 9000);
      await ready().getByRole("heading", { name: "Ready for games: all 7 set" }).waitFor({ timeout: 15000 });
      await wait(600);
      await crop("06-pebble-ready", ready());
    });
  }
  {
    const { go } = await open("demo-atlas");
    await step("devices", async () => {
      await go("#devices", 9000);
      if (!before) await screensSec().getByRole("group", { name: "Where your screens sit" }).waitFor({ timeout: 15000 });
      await wait(800);
      await p.evaluate(() => scrollTo(0, 0));
      await shot("07-devices", { fullPage: true });
    });
    if (!before) {
      await step("screens", async () => {
        const s = screensSec();
        await crop("08-screens", s);
        await s.getByRole("combobox", { name: "Refresh rate for LG 27GP850" }).selectOption("165");
        const card = region("Sets LG 27GP850 to 2560 × 1440 at 165 Hz");
        await card.getByText("2560 × 1440 at 60 Hz").first().waitFor({ timeout: 15000 });
        await wait(600);
        await crop("09-refresh-card", card);
        await approve(card);
        const keep = s.getByRole("alertdialog", { name: "Keep these settings?" });
        await keep.waitFor({ timeout: 15000 });
        await wait(1500);
        await crop("10-keep", s.locator(".scr-card"));
        await keep.getByRole("button", { name: "Keep" }).click();
        await s.getByText("Kept. Undo still puts it back.").waitFor({ timeout: 10000 });
        await wait(600);
        await crop("11-kept", s.locator(".scr-card"));
      });
      await step("dell", async () => {
        const s = screensSec();
        await s.getByRole("group", { name: "Where your screens sit" }).getByRole("button", { name: /^Dell P2422H/ }).click();
        await s.getByRole("group", { name: "Dell P2422H settings" }).waitFor({ timeout: 10000 });
        await wait(600);
        await crop("12-dell", s);
      });
    }
  }
  if (!before) {
    const { go } = await open("demo-pebble");
    await step("pebble-screens", async () => {
      await go("#devices", 9000);
      const s = screensSec();
      await s.getByRole("group", { name: /settings$/ }).waitFor({ timeout: 15000 });
      await wait(600);
      await crop("13-pebble-screens", s);
    });
  }
  {
    const { go } = await open("demo-atlas");
    await step("windows", async () => {
      await go("#windows", 9000);
      if (!before) await km().getByText("English (United States) · US").waitFor({ timeout: 15000 });
      await wait(800);
      await p.evaluate(() => scrollTo(0, 0));
      await shot("14-windows", { fullPage: false });
    });
    if (!before) {
      await step("km", async () => {
        await crop("15-keyboard-mouse", km());
        await km().getByRole("button", { name: "Stop Left Alt + Shift switching" }).click();
        const dialog = p.getByRole("dialog");
        await dialog.getByText("Left Alt + Shift").first().waitFor({ timeout: 15000 });
        await wait(800);
        await crop("16-hotkey-card", dialog);
        await approve(dialog);
        await dialog.getByRole("button", { name: /Close/ }).first().waitFor({ timeout: 15000 });
        await wait(800);
        await crop("17-hotkey-done", dialog);
        await dialog.getByRole("button", { name: /Close/ }).first().click();
        await km().getByText(/only\. No other keys switch\./).waitFor({ timeout: 15000 });
        await wait(600);
        await km().getByRole("slider", { name: "Text size" }).fill("150");
        await km().getByRole("slider", { name: "Pointer size" }).fill("5");
        await wait(800);
        await crop("18-keyboard-mouse-after", km());
      });
    }
  }
}
await finish();
