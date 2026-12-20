// Pictures for review of claude/whats-running. Not part of the app. Usage: node shots.mjs <origin> <prefix> <light|dark> [video]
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

// ---- whats-running: Logs' Right now, End this app, Lower priority, and Slow or loud's link to the row ----
const rowOf = (name) => p.locator("li.rn-row", { has: p.locator(".rn-name b", { hasText: name }) }).first();
const openRow = async (name) => { await rowOf(name).locator(".rn-main").click(); await wait(700); };
/** Opens Show what runs when it's there, waits for Apply to wake up, and presses it. */
async function approve(card, before) {
  const reveal = card.getByRole("button", { name: "Show what runs" });
  if (await reveal.count()) await reveal.click({ timeout: 15000 });
  const go = card.getByRole("button", { name: "Apply", exact: true });
  await go.waitFor({ timeout: 10000 });
  for (let i = 0; i < 40 && await go.isDisabled(); i++) await wait(250);
  if (before) await before();
  await go.click();
}
if (prefix.startsWith("before")) {
  const { go } = await open("demo-atlas");
  await step("logs", async () => { await go("#logs", 9000); await shot("01-logs", { fullPage: true }); });
  await step("slow-loud", async () => {
    await go("#overview", 9000);
    await p.getByRole("button", { name: "Slow or loud? Check now" }).click();
    const sheet = p.getByRole("dialog");
    await sheet.getByText(/Here's|Nothing looks wrong|The fans/).first().waitFor({ timeout: 15000 });
    await wait(3000);
    await crop("02-slow-loud", sheet.locator(".sheet"));
  });
} else if (video) {
  const { go } = await open("demo-atlas");
  await step("video", async () => {
    await go("#overview", 9000);
    mark();
    await wait(800);
    await p.getByRole("button", { name: "Slow or loud? Check now" }).click();
    const sheet = p.getByRole("dialog");
    const cause = sheet.getByText("Microsoft Excel isn't responding", { exact: true });
    await cause.waitFor({ timeout: 15000 });
    await wait(2500);
    await sheet.locator("li", { has: cause }).getByRole("button", { name: "Show the app" }).click();
    await p.getByRole("list", { name: "Apps" }).waitFor({ timeout: 15000 });
    await wait(2500);
    await rowOf("Microsoft Excel").getByRole("button", { name: "End this app…" }).click();
    const card = p.getByRole("region", { name: "End Excel" });
    await card.getByText("Its window closes", { exact: true }).waitFor({ timeout: 15000 });
    await card.scrollIntoViewIfNeeded();
    await wait(2500);
    await approve(card, () => wait(1500));
    await p.getByText("Excel is closed. Rig checked: none of its processes are running.", { exact: true }).waitFor({ timeout: 20000 });
    await wait(2500);
    await rowOf("Microsoft Excel").locator(".rn-main").click();
    await wait(2500);
  });
  await done("end-video");
} else {
  {
    const { go } = await open("demo-atlas");
    await step("right-now", async () => {
      await go("#running", 9000);
      await p.getByRole("list", { name: "Apps" }).waitFor({ timeout: 15000 });
      await wait(1500);
      await shot("01-right-now", { fullPage: true });
      await crop("02-totals", p.getByRole("list", { name: "The whole PC right now" }));
      await crop("03-apps", p.locator(".rn-list-box"));
    });
    await step("sort", async () => {
      await p.getByRole("button", { name: "Memory", exact: true }).click();
      await wait(1200);
      await crop("04-sort-memory", p.locator(".rn-list-box").getByRole("list", { name: "Apps" }));
      await p.getByRole("button", { name: "Processor", exact: true }).click();
      await wait(600);
    });
    await step("excel", async () => {
      await openRow("Microsoft Excel");
      await crop("05-excel-open", rowOf("Microsoft Excel"));
      await rowOf("Microsoft Excel").getByRole("button", { name: "End this app…" }).click();
      const card = p.getByRole("region", { name: "End Excel" });
      await card.getByText("Its window closes", { exact: true }).waitFor({ timeout: 15000 });
      await wait(800);
      await crop("06-end-card", rowOf("Microsoft Excel"));
      await approve(card, async () => { await wait(400); await crop("07-end-approve", card); });
      await p.getByText("Excel is closed. Rig checked: none of its processes are running.", { exact: true }).waitFor({ timeout: 20000 });
      await wait(1200);
      await crop("08-ended", rowOf("Microsoft Excel"));
    });
  }
  {
    const { go } = await open("demo-atlas");
    await step("lower", async () => {
      await go("#running", 9000);
      await p.getByRole("list", { name: "Apps" }).waitFor({ timeout: 15000 });
      await openRow("HandBrake");
      await rowOf("HandBrake").getByRole("button", { name: "Lower priority" }).click();
      const card = p.getByRole("region", { name: "Lower HandBrake's priority" });
      await card.getByRole("list", { name: "What changes" }).waitFor({ timeout: 15000 });
      await wait(800);
      await crop("09-lower-card", rowOf("HandBrake"));
      await approve(card);
      await rowOf("HandBrake").getByText("Below normal priority", { exact: true }).waitFor({ timeout: 20000 });
      await wait(1200);
      await crop("10-lowered", rowOf("HandBrake"));
    });
    await step("explorer", async () => {
      await rowOf("HandBrake").locator(".rn-main").click();
      await openRow("Windows Explorer");
      await crop("11-explorer", rowOf("Windows Explorer"));
      await rowOf("Windows Explorer").locator(".rn-main").click();
      await openRow("Client Server Runtime Process");
      await crop("12-windows-own", rowOf("Client Server Runtime Process"));
    });
  }
  {
    const { go } = await open("demo-atlas");
    await step("slow-loud", async () => {
      await go("#overview", 9000);
      await p.getByRole("button", { name: "Slow or loud? Check now" }).click();
      const sheet = p.getByRole("dialog");
      await sheet.getByText("Microsoft Excel isn't responding", { exact: true }).waitFor({ timeout: 15000 });
      await wait(3000);
      await crop("13-slow-loud", sheet.locator(".sheet"));
      await sheet.getByRole("button", { name: "Show the app" }).first().click();
      await p.getByRole("list", { name: "Apps" }).waitFor({ timeout: 15000 });
      await wait(1500);
      await shot("14-slow-loud-row");
    });
  }
  {
    const { go } = await open("demo-atlas");
    await step("phone", async () => {
      await p.setViewportSize({ width: 390, height: 844 });
      await go("#running", 9000);
      await p.getByRole("list", { name: "Apps" }).waitFor({ timeout: 15000 });
      await wait(1200);
      await shot("15-phone", { fullPage: true });
    });
  }
}
await finish();
