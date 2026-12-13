// Screenshots of the board close-up from the demo, for review. Not part of the app. Usage: node shots.mjs <url> <prefix> <scheme>
import { chromium } from "playwright";
const [, , url, prefix, scheme = "dark"] = process.argv;
const out = process.env.OUT ?? "shots";
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: scheme });
p.on("pageerror", (e) => console.log("pageerror", e.message));
p.on("console", (m) => { if (m.type() === "error") console.log("console", m.text()); });
const shot = async (name) => { await p.waitForTimeout(1200); await p.screenshot({ path: `${out}/${prefix}-${name}.png` }); console.log("shot", name); };
const plan = () => p.getByRole("group", { name: "Where an upgrade goes" });
const tryStep = async (name, f) => { try { await f(); await shot(name); } catch (e) { console.log("step failed", name, e.message); } };
// The demo asks how to run the AI on first open; pick one ahead so the board is clickable.
// The app keeps its own light or dark setting, so set that too rather than relying on the system scheme.
await p.addInitScript((theme) => { try { localStorage.setItem("rig-ai-mode", "mcp"); localStorage.setItem("rig.appearance.v1", JSON.stringify({ theme })); } catch {} }, scheme);
await p.goto(url);
await p.waitForTimeout(2500);
if (await p.locator(".ai-scrim").count()) { await p.keyboard.press("Escape"); await p.waitForTimeout(500); }
await shot("00-pc");
await p.getByRole("button", { name: /^Motherboard/ }).first().click({ timeout: 30000 });
await p.getByRole("tab", { name: "Slots" }).waitFor({ timeout: 30000 });
await p.waitForTimeout(4000);
await shot("01-board");
await tryStep("02-heat-hover", () => p.getByRole("button", { name: /^Power delivery:/ }).hover());
await tryStep("02b-chipset-hover", () => p.getByRole("button", { name: /^Chipset:/ }).hover());
await tryStep("02c-heat-row-hover", () => p.locator("#bu-heat").hover({ position: { x: 20, y: 10 } }));
await tryStep("02d-power-again", async () => { await p.mouse.move(5, 5); await p.waitForTimeout(800); await p.getByRole("button", { name: /^Power delivery:/ }).hover(); await p.waitForTimeout(2500); });
await tryStep("03-slot-spec", () => p.getByRole("button", { name: /\(M2_3\): free/ }).hover());
await tryStep("04-upgrade-ssd", async () => { await p.mouse.move(5, 5); await plan().getByRole("button", { name: "SSD", exact: true }).click(); });
await tryStep("05-upgrade-memory", () => plan().getByRole("button", { name: "Memory", exact: true }).click());
await tryStep("06-back-panel", async () => {
  await plan().getByRole("button", { name: "Memory", exact: true }).click();
  const h = p.getByRole("heading", { name: "Back panel" });
  if ((await p.locator("#bu-rear, [id*='rear']").count()) === 0 || !(await p.getByRole("button", { name: /^HDMI/ }).isVisible())) await h.click();
  await h.scrollIntoViewIfNeeded();
});
await tryStep("07-bios", async () => { await p.getByRole("tab", { name: "BIOS" }).click(); await p.mouse.move(5, 5); });
await tryStep("08-bios-flash", async () => { await p.getByRole("button", { name: "Show on the board" }).click(); await p.waitForTimeout(1500); });
// The graphics card close-up.
await p.goto(url);
await p.waitForTimeout(2500);
if (await p.locator(".ai-scrim").count()) { await p.keyboard.press("Escape"); await p.waitForTimeout(500); }
await tryStep("09-card-now", async () => {
  await p.getByRole("button", { name: /^Graphics card/ }).first().click({ timeout: 30000 });
  await p.getByRole("tab", { name: "Ports" }).click({ timeout: 30000 });
  await p.waitForTimeout(4000);
  await p.mouse.move(5, 5);
});
await tryStep("10-card-power", () => p.getByRole("button", { name: /^Drawing \d+ W/ }).hover());
await tryStep("11-card-now-open", async () => { await p.mouse.move(5, 5); await p.getByRole("button", { name: "Now", exact: true }).click(); });
await tryStep("12-screen-tip", async () => {
  const dp = p.getByRole("button", { name: /^DisplayPort.*maybe in use/ }).first();
  await dp.scrollIntoViewIfNeeded();
  await p.getByRole("heading", { name: "DisplayPort (3)" }).scrollIntoViewIfNeeded();
  await p.getByRole("button", { name: /^Run at \d+ Hz/ }).first().scrollIntoViewIfNeeded();
});
const home = async () => { await p.goto(url); await p.waitForTimeout(2500); if (await p.locator(".ai-scrim").count()) { await p.keyboard.press("Escape"); await p.waitForTimeout(500); } };
await home();
await tryStep("13-cpu", async () => { await p.getByRole("button", { name: /^Processor/ }).first().click({ timeout: 30000 }); await p.waitForTimeout(4000); await p.mouse.move(5, 5); });
await tryStep("14-cpu-core-tip", () => p.locator("[aria-label^=\"Core 1:\"]").first().hover());
await home();
await tryStep("15-memory", async () => { await p.getByRole("button", { name: /^Memory/ }).first().click({ timeout: 30000 }); await p.waitForTimeout(4000); await p.mouse.move(5, 5); await p.getByRole("list", { name: "Memory sticks" }).scrollIntoViewIfNeeded(); });
await home();
await tryStep("16-storage", async () => { await p.getByRole("button", { name: /^Storage/ }).first().click({ timeout: 30000 }); await p.waitForTimeout(4000); await p.mouse.move(5, 5); });
await tryStep("17-storage-open", async () => { await p.getByRole("button", { name: /in the list below$/ }).first().click(); await p.waitForTimeout(800); });
await home();
await tryStep("18-cooling", async () => { await p.getByRole("button", { name: /^Cooling/ }).first().click({ timeout: 30000 }); await p.waitForTimeout(4000); await p.mouse.move(5, 5); });
await tryStep("19-cooling-curve", () => p.locator(".fan-curve").first().scrollIntoViewIfNeeded());
await b.close();
