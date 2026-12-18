import { describe, expect, it } from "vitest";
import { checkRequirements, findRequirements } from "../src/requirements";
import { fakeClaude } from "../src/testing";

const URL_ = "https://store.steampowered.com/app/1551360/Forza_Horizon_5/";
const PAGE = `SYSTEM REQUIREMENTS
MINIMUM:
**OS:** Windows 10 version 18362.0 or higher
**Processor:** Intel i5-4460 or AMD Ryzen 3 1200
**Memory:** 8 GB RAM
**Graphics:** NVidia GTX 970, AMD RX 470, OR Intel Arc A380
**Storage:** 110 GB available space (SSD recommended)`;
const now = new Date("2026-12-02T12:00:00Z");
const minimum = { cpu: "Intel i5-4460 or AMD Ryzen 3 1200", gpu: "NVidia GTX 970, AMD RX 470, OR Intel Arc A380", memoryGb: 8, storageGb: 110 };

describe("checking requirements against their page", () => {
  it("keeps lines and numbers that are on the page as written", () => {
    expect(checkRequirements({ game: "Forza Horizon 5", minimum: { ...minimum, ssd: true } }, URL_, PAGE, "forza", now)).toEqual({
      game: "Forza Horizon 5", minimum: { ...minimum, ssd: true }, source: { url: URL_, label: "Steam store page" }, readAt: now.toISOString(),
    });
  });

  it("says which line or number isn't on the page, and needs at least one level", () => {
    expect(checkRequirements({ minimum: { ...minimum, gpu: "NVIDIA GeForce GTX 970 4 GB" } }, URL_, PAGE, "forza", now)).toMatch(/minimum.gpu .* isn't on the page as written/);
    expect(checkRequirements({ minimum: { ...minimum, memoryGb: 12 } }, URL_, PAGE, "forza", now)).toMatch(/minimum.memoryGb \(12 GB\) isn't on the page/);
    expect(checkRequirements({ game: "Forza" }, URL_, PAGE, "forza", now)).toMatch(/Give the minimum or the recommended lines/);
  });
});

describe("requirements a page gives in MB", () => {
  const OLD = `MINIMUM:
OS: Windows XP
Processor: 1.8 GHz
Memory: 1024 MB RAM
Graphics: 256 MB video card
Storage: 4,096 MB available space`;

  it("keeps them, as GB", () => {
    const got = checkRequirements({ game: "Old Game", minimum: { memoryGb: 1, vramGb: 0.25, storageGb: 4 } }, URL_, OLD, "old game", now);
    expect(got).toMatchObject({ minimum: { memoryGb: 1, vramGb: 0.25, storageGb: 4 } });
  });

  it("still turns down a number the page doesn't give", () => {
    expect(checkRequirements({ minimum: { memoryGb: 2 } }, URL_, OLD, "old game", now)).toMatch(/minimum.memoryGb \(2 GB\) isn't on the page/);
  });
});

describe("finding a game's requirements", () => {
  it("gives the requirements with the page they came from and every page Claude read", async () => {
    const fetched = (url: string, data: string) => ({ type: "web_fetch_tool_result", tool_use_id: "srvtoolu_1", content: { type: "web_fetch_result", url, content: { type: "document", source: { type: "text", media_type: "text/plain", data } } } });
    const claude = fakeClaude([{ blocks: [fetched("https://www.example.com/forza", "age check"), fetched(URL_, PAGE)], tool: { name: "report_requirements", input: { found: true, game: "Forza Horizon 5", url: URL_, minimum } } }]);
    const found = await findRequirements(claude.client, "forza horizon 5", now);
    expect(found).toMatchObject({ url: URL_, read: ["https://www.example.com/forza", URL_], requirements: { game: "Forza Horizon 5", minimum } });
  });
});
