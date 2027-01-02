// Asks each question in the demo and pictures the answer: the Ask page dark and light, the panel beside a page, a phone.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const out = process.env.OUT, asks = JSON.parse(readFileSync(new URL("./asks.json", import.meta.url)));
const url = "http://localhost:4173/app/?demo";
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const MODES = {
  dark: { theme: "dark", size: [1280, 900] }, light: { theme: "light", size: [1280, 900] },
  panel: { theme: "dark", size: [1280, 900], panel: true }, phone: { theme: "light", size: [390, 844] },
};
async function one(mode, [name, q]) {
  const m = MODES[mode];
  const ctx = await browser.newContext({ viewport: { width: m.size[0], height: m.size[1] }, deviceScaleFactor: 2, colorScheme: m.theme, timezoneId: "America/Los_Angeles", locale: "en-US" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log(name, mode, "pageerror", e.message));
  await p.addInitScript((theme) => { try { localStorage.setItem("rig-ai-mode", "claude-code"); localStorage.setItem("rig-ai-claude-code", "1"); localStorage.setItem("rig.appearance.v1", JSON.stringify({ theme })); } catch {} }, m.theme);
  const settle = async () => {
    const box = p.getByRole("textbox", { name: "Message" }).last();
    await box.waitFor({ timeout: 30000 });
    return box;
  };
  try {
    await p.goto(url + (m.panel ? "#games" : "#chat"));
    await p.waitForTimeout(2000);
    if (await p.locator(".ai-scrim").count()) { await p.keyboard.press("Escape"); await p.waitForTimeout(400); }
    if (m.panel) await p.keyboard.press("Control+J"), await p.waitForTimeout(800);
    let box = await settle();
    const fresh = p.getByRole("button", { name: "New chat" }).last();
    if (await fresh.count()) { await fresh.click().catch(() => {}); await p.waitForTimeout(300); box = await settle(); }
    await box.fill(q); await box.press("Enter");
    await p.getByRole("button", { name: "Stop" }).last().waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
    await p.getByRole("button", { name: "Send" }).last().waitFor({ timeout: 40000 });
    await p.waitForTimeout(1500);
    await p.screenshot({ path: `${out}/${name}-${mode}.png` });
    const card = p.locator(".msg.claude").last();
    await card.screenshot({ path: `${out}/${name}-${mode}-answer.png` }).catch((e) => console.log(name, mode, "no answer crop", e.message.split("\n")[0]));
    if (name.startsWith("01") && !m.panel) {
      await p.getByRole("button", { name: "New chat" }).last().click(); await p.waitForTimeout(400);
      await p.getByRole("button", { name: /^(Past chats|See all)$/ }).first().click(); await p.waitForTimeout(400);
      await p.getByRole("dialog", { name: "Past chats" }).getByText(q).first().click(); await p.waitForTimeout(1500);
      await p.screenshot({ path: `${out}/${name}-${mode}-reopened.png` });
    }
    console.log("shot", name, mode);
  } catch (e) { console.log("failed", name, mode, e.message.split("\n")[0]); await p.screenshot({ path: `${out}/${name}-${mode}-failed.png` }).catch(() => {}); }
  await ctx.close();
}
const jobs = asks.filter((_, i) => i % 2 === Number(process.env.PART)).map((a) => [process.env.MODE, a]);
await Promise.all(Array.from({ length: 3 }, async () => { for (let j; (j = jobs.shift()); ) await one(...j); }));
await browser.close();
