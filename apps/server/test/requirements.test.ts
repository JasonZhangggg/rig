import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameRequirementsReply } from "@rig/core";
import type { Fetch } from "../src/manuals";
import { setup } from "./helpers";

afterEach(() => { vi.useRealTimers(); });

const URL_ = "https://store.steampowered.com/app/1551360/Forza_Horizon_5/";
const PAGE = `<!doctype html><html><head><title>Forza Horizon 5 on Steam</title><script>var lines = "Processor: Intel i9";</script></head><body>
<div class="game_area_sys_req"><h2>System Requirements</h2>
<ul><strong>MINIMUM:</strong><br><ul class="bb_ul"><li>Requires a 64-bit processor and operating system<br></li>
<li><strong>OS:</strong> Windows 10 version 18362.0 or higher<br></li>
<li><strong>Processor:</strong> Intel i5-4460 or AMD Ryzen 3 1200<br></li>
<li><strong>Memory:</strong> 8 GB RAM<br></li>
<li><strong>Graphics:</strong> NVidia GTX 970, AMD RX 470, OR Intel Arc A380<br></li>
<li><strong>Storage:</strong> 110 GB available space</li></ul></ul>
<ul><strong>RECOMMENDED:</strong><br><ul class="bb_ul">
<li><strong>Processor:</strong> Intel i5-8400 or AMD Ryzen&nbsp;5 1500X<br></li>
<li><strong>Memory:</strong> 16 GB RAM<br></li>
<li><strong>Graphics:</strong> NVidia GTX 1070, AMD RX 590, OR Intel Arc A750<br></li>
<li><strong>Storage:</strong> 110 GB available space</li></ul></ul></div></body></html>`;

const good = {
  game: "Forza Horizon 5",
  minimum: { os: "Windows 10 version 18362.0 or higher", cpu: "Intel i5-4460 or AMD Ryzen 3 1200", gpu: "NVidia GTX 970, AMD RX 470, OR Intel Arc A380", memoryGb: 8, storageGb: 110 },
  recommended: { cpu: "Intel i5-8400 or AMD Ryzen 5 1500X", gpu: "NVidia GTX 1070, AMD RX 590, OR Intel Arc A750", memoryGb: 16, storageGb: 110 },
};

/** A pretend internet with the game's store page. Records every address asked for. */
async function lookup(routes: Record<string, () => Response> = { [URL_]: () => new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8" } }) }) {
  const asked: string[] = [];
  const web: Fetch = async (url) => { asked.push(url); return routes[url]?.() ?? new Response("not found", { status: 404 }); };
  const t = await setup({}, web);
  const cookie = await t.signUp("ana@example.com");
  const ask = (game: string, found?: { url: string; requirements: unknown } | null, who: string | undefined = cookie) =>
    t.call("/api/games/requirements", { method: "POST", json: { game, ...(found !== undefined ? { found } : {}) }, cookie: who });
  const reply = async (game: string, found?: { url: string; requirements: unknown } | null, who?: string) => (await (await ask(game, found, who)).json()) as GameRequirementsReply;
  return { ...t, asked, cookie, ask, reply };
}

describe("a game's requirements", () => {
  it("asks the device to look, reads the page itself, keeps the lines that are on it, and shares them between accounts", async () => {
    const t = await lookup();
    expect(await t.reply("forza horizon 5")).toEqual({ requirements: null, lookup: true });
    const { requirements: r } = await t.reply("forza horizon 5", { url: URL_, requirements: good });
    expect(r).toMatchObject({
      game: "Forza Horizon 5", source: { url: URL_, label: "Steam store page" },
      minimum: { cpu: "Intel i5-4460 or AMD Ryzen 3 1200", memoryGb: 8, storageGb: 110 },
      recommended: { gpu: "NVidia GTX 1070, AMD RX 590, OR Intel Arc A750", memoryGb: 16 },
    });
    expect(t.asked).toEqual([URL_]);
    // The same game in other words, from another account, comes from what was kept.
    const other = await t.signUp("bo@example.com");
    expect((await t.reply("Forza-Horizon 5", undefined, other)).requirements).toEqual(r);
    expect(t.asked).toHaveLength(1);
  });

  it("keeps nothing when a line isn't on the page, or only in the page's code", async () => {
    const t = await lookup();
    for (const minimum of [{ ...good.minimum, gpu: "NVIDIA GeForce GTX 970 4 GB" }, { ...good.minimum, memoryGb: 12 }, { cpu: "Intel i9" }]) {
      expect(await t.reply("Forza Horizon 5", { url: URL_, requirements: { minimum } })).toEqual({ requirements: null });
    }
    expect(await t.reply("Forza Horizon 5")).toEqual({ requirements: null, lookup: true });
  });

  it("reads only https pages that answer as text, within a size limit", async () => {
    const big = "https://example.com/big";
    const pdf = "https://example.com/req.pdf";
    const hop = "https://example.com/moved";
    const t = await lookup({
      [big]: () => new Response("x".repeat(4 * 1024 * 1024), { headers: { "content-type": "text/html" } }),
      [pdf]: () => new Response(PAGE, { headers: { "content-type": "application/pdf" } }),
      [hop]: () => new Response(null, { status: 302, headers: { location: "http://example.com/plain" } }),
      "http://example.com/plain": () => new Response(PAGE, { headers: { "content-type": "text/html" } }),
    });
    for (const url of [big, pdf, hop]) expect(await t.reply("Forza Horizon 5", { url, requirements: good })).toEqual({ requirements: null });
    expect(t.asked).toEqual([big, pdf, hop]);
    expect((await t.ask("Forza Horizon 5", { url: "http://example.com/plain", requirements: good })).status).toBe(400);
  });

  it("remembers a game the device couldn't find for a week, without undoing one that was found", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t = await lookup();
    expect(await t.reply("Some Indie Game", null)).toEqual({ requirements: null });
    expect(await t.reply("Some Indie Game")).toEqual({ requirements: null });
    const { requirements: kept } = await t.reply("Forza Horizon 5", { url: URL_, requirements: good });
    expect((await t.reply("Forza Horizon 5", null)).requirements).toEqual(kept);
    vi.setSystemTime(Date.now() + 8 * 864e5);
    expect(await t.reply("Some Indie Game")).toEqual({ requirements: null, lookup: true });
    expect((await t.reply("Forza Horizon 5")).requirements).toEqual(kept);
  });

  it("needs an account, a name, and what was found in Rig's shape", async () => {
    const t = await lookup();
    expect((await t.ask("Forza Horizon 5", undefined, "")).status).toBe(401);
    const bad = await t.ask(" ");
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ message: "Type the game's name." });
    expect((await t.ask("Forza Horizon 5", { url: URL_, requirements: "8 GB" })).status).toBe(400);
    expect((await t.ask("Forza Horizon 5", { url: "not an address", requirements: good })).status).toBe(400);
  });
});

