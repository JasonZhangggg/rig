// Pictures and a short recording of Ask and the waits, from the demo, for review of the UI-motion PRs. Not part of the
// app. Usage: node shots.mjs <url> <prefix> <scheme> [video]
import { chromium } from "playwright";
const [, , base, prefix, scheme = "dark", video] = process.argv;
const out = process.env.OUT ?? "shots";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: video ? 1 : 2, colorScheme: scheme, ...(video ? { recordVideo: { dir: `${out}/video-${prefix}`, size: { width: 1280, height: 800 } } } : {}) });
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("pageerror", e.message));
const shot = async (name) => { if (video) return; await p.screenshot({ path: `${out}/${prefix}-${name}.png` }); console.log("shot", name, Date.now() - t0); };
const step = async (name, f) => { try { await f(); } catch (e) { console.log("step failed", name, e.message); } };
await p.addInitScript((theme) => {
  try {
    localStorage.setItem("rig-ai-mode", "api-key");
    localStorage.setItem("rig-ai-key", "sk-ant-demo-shots-0000000000");
    localStorage.setItem("rig.appearance.v1", JSON.stringify({ theme }));
  } catch {}
}, scheme);
let t0 = Date.now();
await p.goto(`${base}#overview`);
await p.waitForTimeout(450);
await shot("00-splash");
await p.waitForTimeout(3000);
if (await p.locator(".ai-scrim").count()) { await p.keyboard.press("Escape"); await p.waitForTimeout(400); }
await p.goto(`${base}#chat`);
await p.getByRole("textbox", { name: "Message" }).waitFor({ timeout: 30000 });
await p.waitForTimeout(1500);
// A fresh conversation, so the question and answer are the newest things on the page.
await step("new chat", async () => { const n = p.getByRole("button", { name: /^New/ }); if (await n.count()) await n.first().click(); await p.waitForTimeout(600); });
const box = p.getByRole("textbox", { name: "Message" });
await box.fill("What did the recording find?");
await box.press("Enter");
t0 = Date.now();
const at = async (ms) => { const w = ms - (Date.now() - t0); if (w > 0) await p.waitForTimeout(w); };
await at(1600); await shot("01-thinking");
await at(3250); await shot("02-thinking-seconds");
await at(9500); await shot("03-steps");
await step("stream", async () => { await p.locator(".msg.claude .body .word").first().waitFor({ timeout: 40000 }); await p.waitForTimeout(450); await shot("04-streaming"); });
await step("done", async () => { await p.getByRole("button", { name: "Send" }).waitFor({ timeout: 40000 }); await p.waitForTimeout(500); await shot("05-answered"); });
// A second question, so the page is taller than the window and there is somewhere to scroll up to.
await step("second question", async () => { await p.setViewportSize({ width: 1280, height: 600 }); await box.fill("Why is Atlas loud?"); await box.press("Enter"); await p.locator(".msg.claude").nth(1).locator(".body .word").first().waitFor({ timeout: 40000 }); await p.waitForTimeout(600); });
await step("scroll up", async () => { await p.mouse.move(900, 400); await p.mouse.wheel(0, -900);
  for (let i = 0; i < 12; i++) { console.log("probe", i, await p.evaluate(() => { const e = document.scrollingElement; const j = document.querySelector(".chat-jump"); return [e.scrollHeight, e.scrollTop, e.clientHeight, j?.className, document.querySelector(".chat-composer textarea")?.placeholder?.slice(0, 12)].join(" | "); })); await p.waitForTimeout(250); }
  await shot("06-jump-button"); });
await step("more written", async () => { await p.getByRole("button", { name: "Send" }).waitFor({ timeout: 40000 }); await p.waitForTimeout(400); await shot("07-jump-dot"); });
await step("jump", async () => { await p.locator(".chat-jump.is-shown").click(); await p.waitForTimeout(1200); await shot("08-back-at-newest"); });
await step("games", async () => { await p.goto(`${base}#games`); await p.waitForTimeout(300); await shot("09-games-loading"); });
await p.waitForTimeout(800);
await ctx.close();
await b.close();
