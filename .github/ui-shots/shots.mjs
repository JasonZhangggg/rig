// Pictures for review of claude/windows-update. Not part of the app. Usage: node shots.mjs <origin> <prefix> <light|dark> [video]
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

// ---- windows-update: the Windows Update section of My PC's Safety tab ----
const wu = () => p.getByRole("region", { name: "Windows Update", exact: true });
/** Opens Show what runs, waits for Apply to wake up, and presses it. */
async function approve(card, before) {
  await card.getByRole("button", { name: "Show what runs" }).click({ timeout: 15000 });
  const go = card.getByRole("button", { name: "Apply", exact: true });
  await go.waitFor({ timeout: 10000 });
  for (let i = 0; i < 40 && await go.isDisabled(); i++) await wait(250);
  if (before) await before();
  await go.click();
}
if (prefix.startsWith("before")) {
  const { go } = await open("demo-atlas");
  await step("safety", async () => {
    await go("#safety", 9000);
    await p.evaluate(() => scrollTo(0, 0));
    await shot("01-safety", { fullPage: true });
  });
} else if (video) {
  const { go } = await open("demo-atlas");
  await step("video", async () => {
    await go("#safety", 9000);
    mark();
    const s = wu();
    await s.waitFor({ timeout: 10000 });
    await s.scrollIntoViewIfNeeded();
    await p.evaluate(() => scrollBy(0, 120));
    await wait(1800);
    await s.getByRole("button", { name: "Install 2 updates" }).click();
    const card = p.getByRole("region", { name: "Installs 2 Windows updates" });
    await card.getByRole("button", { name: "Show what runs" }).waitFor({ timeout: 15000 });
    await card.scrollIntoViewIfNeeded();
    await wait(2200);
    await approve(card, () => wait(1500));
    await s.getByRole("list", { name: "Each update" }).waitFor({ timeout: 20000 });
    await s.getByRole("list", { name: "Each update" }).scrollIntoViewIfNeeded();
    await wait(2500);
    await s.getByRole("figure").scrollIntoViewIfNeeded();
    await p.evaluate(() => scrollBy(0, 200));
    await wait(2500);
  });
  await done("install-video");
} else {
  {
    const { go } = await open("demo-atlas");
    await step("safety", async () => {
      await go("#safety", 9000);
      await wu().getByRole("list", { name: "Waiting updates" }).waitFor({ timeout: 10000 });
      await wait(800);
      await p.evaluate(() => scrollTo(0, 0));
      await shot("01-safety", { fullPage: true });
      await crop("02-windows-update", wu());
    });
    await step("waiting", async () => {
      const s = wu();
      await crop("03-waiting", s.getByRole("list", { name: "Waiting updates" }), 60);
    });
    await step("recent", async () => {
      await crop("04-recent-strip", wu().getByRole("figure"), 40);
      await crop("05-recent-list", wu().getByRole("list", { name: "Recent updates, newest first" }), 24);
    });
    await step("uninstall", async () => {
      const s = wu();
      await s.getByRole("button", { name: "Uninstall KB5046617" }).click();
      const card = p.getByRole("region", { name: "Uninstalls update KB5046617" });
      await card.getByText("This uninstalls a Windows update, and Rig can't put it back.").waitFor({ timeout: 15000 });
      await wait(800);
      const row = s.getByRole("list", { name: "Recent updates, newest first" }).locator(":scope > li", { hasText: "KB5046617" });
      await crop("06-uninstall-card", row, 20);
      await card.getByRole("textbox").fill("uninstall");
      const go = card.getByRole("button", { name: "Apply", exact: true });
      for (let i = 0; i < 40 && await go.isDisabled(); i++) await wait(250);
      await go.click();
      await s.getByText("Windows removed KB5046617. Restart to finish: Rig won't restart your PC.").waitFor({ timeout: 20000 });
      await wait(800);
      await crop("07-uninstalled", row, 20);
    });
  }
  {
    const { go } = await open("demo-atlas");
    await step("install", async () => {
      await go("#safety", 9000);
      const s = wu();
      await s.getByRole("button", { name: "Install 2 updates" }).click({ timeout: 10000 });
      const card = p.getByRole("region", { name: "Installs 2 Windows updates" });
      await card.getByRole("button", { name: "Show what runs" }).waitFor({ timeout: 15000 });
      await wait(800);
      await crop("08-install-card", card, 20);
      await approve(card, async () => { await wait(400); await crop("09-install-approve", card, 20); });
      // The demo installs in under a second; take the moving bar while it shows.
      await p.locator(".wu-card", { has: p.locator(".wu-working") }).screenshot({ path: `${out}/${prefix}-10-installing.png`, animations: "disabled", timeout: 3000 }).then(() => console.log("shot", prefix, "10-installing")).catch((e) => console.log("no installing shot", e.message.split("\n")[0]));
      await s.getByRole("list", { name: "Each update" }).waitFor({ timeout: 20000 });
      await wait(1200);
      await crop("11-installed", s, 16);
    });
  }
  {
    const { go } = await open("demo-atlas");
    await step("pause", async () => {
      await go("#safety", 9000);
      const s = wu();
      await s.getByRole("group", { name: "Pause for" }).getByRole("button", { name: "2" }).click({ timeout: 10000 });
      await s.getByRole("button", { name: "Pause…" }).click();
      const card = p.getByRole("region", { name: "Pauses Windows updates for 2 weeks" });
      await card.getByRole("button", { name: "Show what runs" }).waitFor({ timeout: 15000 });
      await wait(800);
      await crop("12-pause-card", card, 20);
      await approve(card);
      await s.getByText(/^Paused until [A-Z][a-z]{2} \d{1,2}(, \d{4})?\.$/).waitFor({ timeout: 20000 });
      await wait(800);
      await p.evaluate(() => scrollTo(0, 0));
      await crop("13-paused", s, 16);
    });
  }
  {
    const { go } = await open("demo-atlas");
    await step("hide", async () => {
      await go("#safety", 9000);
      const s = wu();
      await s.getByRole("button", { name: "Hide Realtek Semiconductor Corp. - MEDIA - 6.0.9739.1" }).click({ timeout: 10000 });
      const card = p.getByRole("region", { name: "Hides a Windows update" });
      await card.getByRole("button", { name: "Show what runs" }).waitFor({ timeout: 15000 });
      await wait(600);
      await crop("14-hide-card", card, 20);
      await approve(card);
      await s.getByRole("button", { name: "Hidden: 1" }).waitFor({ timeout: 20000 });
      await s.getByRole("button", { name: "Hidden: 1" }).click();
      await wait(800);
      await crop("15-hidden", s.getByRole("list", { name: "Hidden updates" }), 40);
    });
  }
  {
    const { go } = await open("demo-comet");
    await step("comet", async () => {
      await go("#safety", 9000);
      await wu().getByRole("list", { name: "Waiting updates" }).waitFor({ timeout: 10000 });
      await wait(800);
      await crop("16-comet-paused", wu());
    });
  }
  {
    const { go } = await open("demo-pebble");
    await step("pebble", async () => {
      await go("#safety", 9000);
      await wu().waitFor({ timeout: 10000 });
      await wait(800);
      await crop("17-pebble-up-to-date", wu());
    });
  }
}
await finish();
