// Pictures for review of claude/test-my-pc. Not part of the app. Usage: node shots.mjs <origin> <prefix> <light|dark> [video]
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

// ---- test-my-pc: My PC's Test tab, the storage map's link, Tune's row and Ask's test card ----
const drives = () => p.getByRole("list", { name: "Drives to test" });
const driveBox = (cap) => drives().locator(":scope > li").filter({ has: p.locator(".pt-cap", { hasText: cap }) });
const loadSection = () => p.locator("section", { has: p.getByRole("heading", { name: "Under load", exact: true }) });
async function ask(q) {
  const box = p.getByRole("textbox", { name: "Message" });
  await box.waitFor({ timeout: 15000 });
  await box.fill(q);
  await box.press("Enter");
}
if (video) {
  const { go } = await open("demo-atlas");
  /** Scrolls whatever holds the page so the element's top sits `gap` pixels from the window's top. */
  const bring = async (loc, gap = 70) => {
    const bb = await loc.first().boundingBox();
    if (!bb) return;
    await p.mouse.move(820, 450);
    await p.mouse.wheel(0, bb.y - gap);
    await wait(700);
  };
  await step("video", async () => {
    await go("#test", 8000);
    await wait(1200);
    mark();
    await wait(2200);
    await bring(loadSection(), 40);
    await wait(900);
    const setup = p.locator(".pt-setup");
    await setup.getByRole("button", { name: "Both", exact: true }).click();
    await setup.getByRole("button", { name: "3 min", exact: true }).click();
    await wait(800);
    await setup.getByRole("button", { name: "Start load test" }).click();
    await p.getByRole("button", { name: "Stop test" }).waitFor({ timeout: 10000 });
    await bring(p.locator(".pt-live"), 40);
    await p.getByRole("region", { name: /^Processor: / }).waitFor({ timeout: 40000 });
    await wait(500);
    await bring(p.locator(".pt-result"), 40);
    await wait(3200);
    await bring(p.locator(".pt-result .tc"), 60);
    await wait(2800);
  });
  await done("load-video");
} else if (prefix.startsWith("before")) {
  // Main has no Test tab: the places that link to it, as they were.
  const { go } = await open("demo-atlas");
  await step("storage", async () => {
    await go("#pc/ssd", 9000);
    await crop("12-storage-row", p.getByRole("list", { name: "Drives" }).locator(":scope > li").first());
  });
  await step("tune", async () => {
    await go("#tune", 6000);
    await crop("13-tune-row", p.locator("section", { has: p.getByRole("heading", { name: "Worth trying" }) }));
  });
} else {
  {
    const { go } = await open("demo-atlas");
    await step("tab", async () => {
      await go("#test", 9000);
      await driveBox("C:").waitFor({ timeout: 15000 });
      await wait(800);
      await p.evaluate(() => scrollTo(0, 0));
      await shot("01-test-tab", { fullPage: true });
      await crop("02-drive-ssd", driveBox("C:"));
      await crop("03-drive-hdd", driveBox("D:"));
      await crop("04-load-result", loadSection());
      await crop("05-cpu-card", p.getByRole("region", { name: /^Processor: / }));
      await crop("06-chart", p.locator(".pt-result .tc"));
    });
    await step("drive-running", async () => {
      await driveBox("D:").getByRole("button", { name: /^Test again: D:/ }).click();
      await wait(450);
      await crop("07-drive-running", driveBox("D:"));
      await driveBox("D:").getByText("Tested 1 minute ago").waitFor({ timeout: 15000 });
      await wait(600);
      await crop("08-drive-retested", driveBox("D:"));
    });
    await step("load-running", async () => {
      const setup = p.locator(".pt-setup");
      await setup.getByRole("button", { name: "Both", exact: true }).click();
      await setup.getByRole("button", { name: "3 min", exact: true }).click();
      await wait(300);
      await crop("09-load-setup", setup);
      await setup.getByRole("button", { name: "Start load test" }).click();
      await p.getByRole("button", { name: "Stop test" }).waitFor({ timeout: 10000 });
      await wait(6500);
      await crop("10-load-running", p.locator(".pt-live"));
      await p.getByRole("button", { name: "Stop test" }).click();
      await p.getByText(/You stopped it after/).waitFor({ timeout: 15000 });
      await wait(800);
      await crop("11-load-stopped", loadSection());
    });
  }
  {
    const { go } = await open("demo-atlas");
    await step("storage", async () => {
      await go("#pc/ssd", 9000);
      await crop("12-storage-row", p.getByRole("list", { name: "Drives" }).locator(":scope > li").first());
    });
    await step("tune", async () => {
      await go("#tune", 6000);
      await crop("13-tune-row", p.locator("section", { has: p.getByRole("heading", { name: "Worth trying" }) }));
    });
    await step("search", async () => {
      await p.getByRole("button", { name: /Search or ask/ }).first().click();
      const dlg = p.getByRole("dialog", { name: "Search" });
      await dlg.getByRole("textbox", { name: "Search" }).fill("benchmark");
      await wait(900);
      await crop("18-search-benchmark", dlg);
      await p.keyboard.press("Escape");
    });
  }
  {
    const { go } = await open("demo-atlas");
    await step("ask-disk", async () => {
      await go("#chat", 7000);
      await ask("Is my SSD as fast as it should be?");
      const card = p.getByRole("region", { name: "Speed test of C: (990 PRO 2 TB)" });
      await card.getByRole("button", { name: "Start" }).waitFor({ timeout: 30000 });
      await wait(800);
      await crop("14-ask-disk-card", p.locator(".msg.claude").last());
      await card.getByRole("button", { name: "Start" }).click();
      await card.getByRole("button", { name: "Open Test my PC" }).waitFor({ timeout: 20000 });
      await wait(800);
      await crop("15-ask-disk-done", card);
    });
    await step("ask-load", async () => {
      await ask("Is my processor throttling?");
      const card = p.getByRole("region", { name: "Load test: processor and graphics card, 3 minutes" });
      await card.getByRole("button", { name: "Start" }).waitFor({ timeout: 30000 });
      await wait(800);
      await crop("16-ask-load-card", card);
    });
  }
  {
    const { go } = await open("demo-comet");
    await step("comet", async () => {
      await go("#test", 9000);
      const setup = p.locator(".pt-setup");
      await setup.getByRole("button", { name: "Processor", exact: true }).click();
      await setup.getByRole("button", { name: "1 min", exact: true }).click();
      await setup.getByRole("button", { name: "Start load test" }).click();
      await p.getByRole("region", { name: /^Processor: / }).waitFor({ timeout: 30000 });
      await wait(800);
      await crop("17-comet-laptop-cpu", loadSection());
    });
  }
}
await finish();
