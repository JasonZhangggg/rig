// Pictures for review of claude/apps-dev-setup. Not part of the app. Usage: node shots.mjs <origin> <prefix> <light|dark> [video]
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


// ---- apps-dev-setup: My PC's Apps and setup tab ----
const region = (name) => p.getByRole("region", { name });
const sec = (id) => p.locator(`section#${id}`);
/** Opens Show what runs when there is one, types the red card's word, waits for Apply to wake up, and presses it. */
async function approve(card, word, before) {
  const show = card.getByRole("button", { name: "Show what runs" });
  if (await show.count()) await show.click({ timeout: 15000 });
  if (word) await card.getByRole("textbox").fill(word);
  const go = card.getByRole("button", { name: "Apply", exact: true });
  await go.waitFor({ timeout: 10000 });
  for (let i = 0; i < 40 && await go.isDisabled(); i++) await wait(250);
  if (before) await before();
  await go.click();
}
const before = prefix.startsWith("before");

if (video) {
  const { go } = await open("demo-atlas");
  await step("apps-video", async () => {
    await go("#apps", 9000);
    await p.getByRole("list", { name: "Apps with updates" }).waitFor({ timeout: 20000 });
    mark();
    await wait(2500);
    const up = sec("ap-updates");
    await up.scrollIntoViewIfNeeded();
    await wait(1500);
    await up.getByRole("button", { name: /^Update all 13$/ }).click();
    const card = region("Updates 13 apps");
    await card.getByText("Runs app installers").waitFor({ timeout: 15000 });
    await card.scrollIntoViewIfNeeded();
    await wait(2000);
    await approve(card, "update", () => wait(1200));
    await up.locator(".ap-working").waitFor({ timeout: 10000 });
    await up.locator(".ap-working").scrollIntoViewIfNeeded();
    await up.getByText(/of 13 updated\./).waitFor({ timeout: 40000 });
    await up.getByText(/of 13 updated\./).scrollIntoViewIfNeeded();
    await wait(3000);
    const acc = sec("ap-access");
    await acc.scrollIntoViewIfNeeded();
    await wait(800);
    await acc.getByRole("textbox", { name: "Folder" }).pressSequentially("D:\\Photos", { delay: 60 });
    await acc.getByRole("button", { name: "Check it…" }).click();
    const fc = region("Gives your account access to a folder");
    await fc.getByText("No access").waitFor({ timeout: 15000 });
    await fc.scrollIntoViewIfNeeded();
    await wait(2200);
    await approve(fc, null, () => wait(1000));
    await acc.getByRole("button", { name: "Undo" }).waitFor({ timeout: 15000 });
    await wait(2800);
  });
  await done("apps-video");
} else if (before) {
  const { go } = await open("demo-atlas");
  await step("before-pc", async () => {
    await go("#devices", 9000);
    await wait(800);
    await crop("01-tabs", p.locator(".pc-head"));
  });
} else {
  {
    const { go } = await open("demo-atlas");
    await step("apps", async () => {
      await go("#apps", 9000);
      await p.getByRole("list", { name: "Apps with updates" }).waitFor({ timeout: 20000 });
      await p.getByRole("list", { name: "Linux distributions" }).waitFor({ timeout: 15000 });
      await wait(800);
      await p.evaluate(() => scrollTo(0, 0));
      await shot("01-apps", { fullPage: true });
      await crop("02-verdict", p.locator(".ap-verdict"));
      await crop("03-updates", sec("ap-updates"));
    });
    await step("update-card", async () => {
      const up = sec("ap-updates");
      await up.getByRole("button", { name: "Show all 14" }).click();
      await wait(400);
      await crop("04-all-apps", up.getByRole("list", { name: "Apps with updates" }));
      await up.getByRole("button", { name: /^Update all 13$/ }).click();
      const card = region("Updates 13 apps");
      await card.getByText("Runs app installers").waitFor({ timeout: 15000 });
      await wait(600);
      await crop("05-update-card", card);
      await approve(card, "update");
      await up.locator(".ap-working").waitFor({ timeout: 10000 });
      await wait(3500);
      await crop("06-updating", up.locator(".ap-card"));
      await up.getByText(/of 13 updated\./).waitFor({ timeout: 40000 });
      await wait(1500);
      await crop("07-update-done", up.locator(".ap-card"));
    });
    await step("features", async () => {
      const f = sec("ap-features");
      await crop("08-features", f);
      const tile = f.locator(".ap-feat").filter({ hasText: "Windows Sandbox" });
      await tile.getByRole("button", { name: "Turn on…" }).click();
      const card = region("Turns on Windows Sandbox");
      await card.getByText("On after a restart").first().waitFor({ timeout: 15000 });
      await wait(600);
      await crop("09-feature-card", card);
      await approve(card);
      await f.getByText(/^Restart to finish$/).waitFor({ timeout: 15000 });
      await wait(800);
      await crop("10-restart", f);
      await f.getByRole("button", { name: "Restart now…" }).click();
      const r = region("Restart this PC");
      await r.getByText("Started 3 days ago").waitFor({ timeout: 15000 });
      await wait(600);
      await crop("11-restart-card", r);
    });
    await step("wsl", async () => {
      const w = sec("ap-wsl");
      await crop("12-wsl", w);
      await w.getByRole("button", { name: "Remove Ubuntu-24.04" }).click();
      const card = region("Removes Ubuntu-24.04");
      await card.getByText("This deletes Ubuntu-24.04 and every file in it.").waitFor({ timeout: 15000 });
      await wait(600);
      await crop("13-wsl-remove-card", card);
      await w.getByRole("button", { name: "Remove Ubuntu-24.04" }).click();
      await w.getByRole("button", { name: "Install…" }).click();
      const inst = region("Installs Ubuntu-22.04");
      await inst.getByText("Not installed").waitFor({ timeout: 15000 });
      await wait(600);
      await crop("14-wsl-install-card", inst);
    });
    await step("path", async () => {
      const ps = sec("ap-path");
      await ps.getByRole("button", { name: /The PC's PATH/ }).click();
      await wait(300);
      await crop("15-path", ps);
      await ps.getByRole("textbox", { name: "Add a folder to the end" }).fill("C:\\Tools\\ffmpeg\\bin");
      await ps.getByRole("button", { name: "Add to PATH…" }).click();
      const card = region("Adds a folder to your PATH");
      await card.getByRole("list", { name: "Your PATH after this change" }).waitFor({ timeout: 15000 });
      await wait(600);
      await crop("16-path-card", card);
      await approve(card);
      await ps.getByText(/Programs you open from now on/).waitFor({ timeout: 15000 });
      await wait(800);
      await crop("17-path-done", ps);
    });
    await step("access", async () => {
      const acc = sec("ap-access");
      await acc.getByRole("textbox", { name: "Folder" }).fill("C:\\Program Files\\Steam");
      await wait(300);
      await crop("18-access-refused", acc);
      await acc.getByRole("textbox", { name: "Folder" }).fill("D:\\Photos");
      await acc.getByRole("button", { name: "Check it…" }).click();
      const card = region("Gives your account access to a folder");
      await card.getByText("No access").waitFor({ timeout: 15000 });
      await wait(600);
      await crop("19-access-card", card);
      await approve(card);
      await acc.getByRole("button", { name: "Undo" }).waitFor({ timeout: 15000 });
      await wait(800);
      await crop("20-access-done", acc);
    });
  }
  {
    const { go } = await open("demo-pebble");
    await step("pebble", async () => {
      await go("#apps", 9000);
      await p.getByRole("list", { name: "Set up WSL" }).waitFor({ timeout: 20000 });
      await p.getByRole("list", { name: "Apps with updates" }).waitFor({ timeout: 20000 });
      await wait(800);
      await p.evaluate(() => scrollTo(0, 0));
      await shot("21-pebble-apps", { fullPage: true });
    });
  }
}
await finish();
