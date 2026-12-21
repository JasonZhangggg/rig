// Pictures for review of claude/devices-printers. Not part of the app. Usage: node shots.mjs <origin> <prefix> <light|dark> [video]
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


// ---- devices-printers: My PC's Devices tab, with Sound, Printers and the device actions ----
const region = (name) => p.getByRole("region", { name });
/** Opens Show what runs (or Review), waits for Apply to wake up, and presses it. */
async function approve(card, before) {
  const show = card.getByRole("button", { name: /^(Show what runs|Review)/ });
  if (await show.count()) await show.first().click({ timeout: 15000 });
  const go = card.getByRole("button", { name: "Apply", exact: true });
  await go.waitFor({ timeout: 10000 });
  for (let i = 0; i < 40 && await go.isDisabled(); i++) await wait(250);
  if (before) await before();
  await go.click();
}
const before = prefix.startsWith("before");
const tile = (where, name) => where.locator("li").filter({ has: p.getByText(name, { exact: true }) }).first();
const devices = async (go) => { await go("#devices", 9000); await p.getByRole("list", { name: "Needs a look" }).waitFor({ timeout: 15000 }); await wait(800); };

if (video) {
  const { go } = await open("demo-atlas");
  await step("printers-video", async () => {
    await devices(go);
    const prn = p.locator("section.prn");
    await prn.scrollIntoViewIfNeeded();
    await p.evaluate(() => scrollBy(0, -40));
    mark();
    await wait(2500);
    await tile(prn, "HP OfficeJet Pro 9015e").getByRole("button", { name: "Clear stuck jobs" }).click();
    const card = region("Clears stuck print jobs");
    await card.getByText("Jobs waiting:").waitFor({ timeout: 15000 });
    await card.scrollIntoViewIfNeeded();
    await wait(2200);
    await approve(card, () => wait(1200));
    await p.getByRole("heading", { level: 2, name: "HP OfficeJet Pro 9015e is offline." }).waitFor({ timeout: 15000 });
    await prn.scrollIntoViewIfNeeded();
    await wait(1800);
    const snd = p.locator("section.snd");
    await snd.scrollIntoViewIfNeeded();
    await wait(1200);
    await tile(snd, "Headphones (WH-1000XM5)").getByRole("button", { name: "Make default" }).click();
    const dc = region("Changes the default speaker");
    await dc.getByText("Default speaker:").waitFor({ timeout: 15000 });
    await dc.scrollIntoViewIfNeeded();
    await wait(2000);
    await approve(dc, () => wait(1000));
    await p.getByText("Headphones (WH-1000XM5) is the default speaker now, for apps and calls.").waitFor({ timeout: 15000 });
    await snd.scrollIntoViewIfNeeded();
    await wait(2500);
  });
  await done("devices-video");
} else {
  {
    const { go } = await open("demo-atlas");
    await step("devices", async () => {
      await devices(go);
      await p.evaluate(() => scrollTo(0, 0));
      await shot("01-devices", { fullPage: true });
    });
    if (!before) {
      await step("sound", async () => {
        const snd = p.locator("section.snd");
        await crop("02-sound", snd);
        await tile(snd, "Headphones (WH-1000XM5)").getByRole("button", { name: "Make default" }).click();
        const card = region("Changes the default speaker");
        await card.getByText("Default speaker:").waitFor({ timeout: 15000 });
        await wait(600);
        await crop("03-default-card", card);
        await approve(card);
        await p.getByText("Headphones (WH-1000XM5) is the default speaker now, for apps and calls.").waitFor({ timeout: 15000 });
        await wait(800);
        await crop("04-default-done", snd);
      });
      await step("mic", async () => {
        const snd = p.locator("section.snd");
        const mic = tile(snd, "Microphone (Shure MV7+)");
        await mic.getByRole("button", { name: "Test it" }).click();
        await mic.getByRole("meter").waitFor({ timeout: 15000 });
        await wait(900);
        await crop("05-mic-meter", snd.getByRole("group", { name: "Input" }));
        await mic.getByText("Rig heard you, so it works.").waitFor({ timeout: 20000 });
        await wait(400);
        await crop("05b-mic-heard", snd.getByRole("group", { name: "Input" }));
      });
      await step("printers", async () => {
        const prn = p.locator("section.prn");
        await crop("06-printers", prn);
        await tile(prn, "HP OfficeJet Pro 9015e").getByRole("button", { name: "Clear stuck jobs" }).click();
        const card = region("Clears stuck print jobs");
        await card.getByText("Jobs waiting:").waitFor({ timeout: 15000 });
        await wait(600);
        await crop("07-clear-card", card);
        await approve(card);
        await p.getByRole("heading", { level: 2, name: "HP OfficeJet Pro 9015e is offline." }).waitFor({ timeout: 15000 });
        await wait(800);
        await crop("08-clear-done", prn);
      });
      await step("printer-default", async () => {
        const prn = p.locator("section.prn");
        await tile(prn, "Canon PIXMA TS6420").getByRole("button", { name: "Make default" }).click();
        const card = region("Changes the default printer");
        await card.getByText("Default printer:").waitFor({ timeout: 15000 });
        await wait(600);
        await crop("09-printer-default-card", card);
      });
      await step("remove", async () => {
        const prn = p.locator("section.prn");
        await tile(prn, "Canon PIXMA TS6420").getByRole("button", { name: "More for Canon PIXMA TS6420" }).click();
        await p.getByRole("menuitem", { name: "Remove this printer…" }).click();
        const card = region("Removes a printer");
        await card.getByText("This removes Canon PIXMA TS6420 from Windows, and Rig can't add it back.").waitFor({ timeout: 15000 });
        await wait(600);
        await crop("10-remove-card", card);
      });
      await step("restart", async () => {
        await p.evaluate(() => scrollTo(0, 0));
        await p.getByRole("list", { name: "Needs a look" }).getByRole("button", { name: "Restart it…" }).click();
        const card = region("Restart 8BitDo Ultimate 2C");
        await card.getByText(/Windows stops it and starts it again/).waitFor({ timeout: 15000 });
        await wait(800);
        await crop("11-restart-card", card);
      });
      await step("rows", async () => {
        const pads = p.getByRole("list", { name: "Game controllers" });
        await pads.getByRole("button", { name: "More for 8BitDo Ultimate 2C" }).click();
        await p.getByRole("menuitem", { name: "Restart this device…" }).waitFor({ timeout: 5000 });
        await wait(400);
        await crop("12-device-menu", p.locator("section.devices-group").filter({ has: pads }), 16, 0);
        await p.keyboard.press("Escape");
        const bt = p.getByRole("list", { name: "Bluetooth" });
        await bt.getByRole("button", { name: "Forget…" }).click();
        const card = region("Forgets a Bluetooth device");
        await card.getByText("This unpairs the device, and Rig can't pair it again.").waitFor({ timeout: 15000 });
        await wait(800);
        await crop("13-forget-card", card);
      });
    }
  }
  {
    const { go } = await open("demo-pebble");
    await step("pebble", async () => {
      await go("#devices", 9000);
      await p.getByRole("list", { name: "Needs a look" }).waitFor({ timeout: 15000 });
      await wait(800);
      await p.evaluate(() => scrollTo(0, 0));
      await shot("14-pebble-devices", { fullPage: true });
    });
  }
}
await finish();
