import { describe, expect, it } from "vitest";
import { FACT_TEXT_MAX, factPages, factText, findDiagrams } from "@rig/core";
import { renderSampleManual, sampleBoardFacts, sampleBoardManual } from "@rig/core/demo";
import { parseFacts, readManualFacts } from "../src/manualFacts";
import { fakeClaude } from "../src/testing";

const board = { maker: "MSI", model: "MAG B650 TOMAHAWK WIFI" };
const { pages } = renderSampleManual(sampleBoardManual(board.maker, board.model));
const sent = factText(factPages({ diagrams: findDiagrams(pages) }).map((n) => pages.find((p) => p.n === n)!));
const answer = JSON.stringify({
  maxMemoryGb: [192, 3], memoryOrder: [["A2", "B2", "A1", "B1"], 7],
  m2Slots: [[["M2_1", "cpu", []], ["M2_2", "cpu", []], ["M2_3", "chipset", ["PCI_E2"]]], 8],
  fanHeaders: [[["CPU_FAN", 1], ["PUMP_FAN", 3], ["CHA_FAN1", 1], ["CHA_FAN2", 1], ["CHA_FAN3", 1]], 10],
  flashback: [true, 3],
});

describe("reading a board manual's facts", () => {
  it("sends the spec and slot pages with their numbers, and keeps each fact with its page", async () => {
    const claude = fakeClaude([{ text: `Here they are: ${answer}` }]);
    const r = await readManualFacts(claude.client, sent, board);
    expect(r.reading).toEqual(sampleBoardFacts);
    const asked = JSON.stringify(claude.seen[0].messages);
    expect(asked).toContain("Board: MSI MAG B650 TOMAHAWK WIFI");
    for (const n of [3, 7, 8, 10]) expect(asked).toContain(`Page ${n}:`);
    expect(asked).not.toContain("Page 9:");
  });

  it("asks for each drive slot once, and not the Wi-Fi card's", async () => {
    const claude = fakeClaude([{ text: answer }]);
    await readManualFacts(claude.client, sent, board);
    expect(JSON.stringify(claude.seen[0].system)).toMatch(/M\.2 slot that takes a drive, each once[\s\S]*Leave out a slot for a Wi-Fi or Bluetooth card/);
  });

  it("sends no more than three pages of text", async () => {
    const claude = fakeClaude([{ text: answer }]);
    const long = factText([3, 7, 8, 10].map((n) => ({ n, text: `Page text ${"x".repeat(7000)}` })));
    await readManualFacts(claude.client, long, board);
    const text = (claude.seen[0].messages[0] as { content: string }).content;
    expect(text.length).toBeLessThanOrEqual(FACT_TEXT_MAX + 200);
    expect(long.map((p) => p.n)).toEqual([3, 7, 8]);
  });

  it("drops a fact that cites a page it wasn't sent, and gives nothing for a refusal or an answer with no facts", async () => {
    expect(parseFacts('{"maxMemoryGb":[192,40],"flashback":[true,3]}', [3, 7])).toEqual({ flashback: { value: true, page: 3 } });
    expect(parseFacts("I can't find those facts.", [3])).toBeNull();
    expect((await readManualFacts(fakeClaude([{ text: "No.", stop: "refusal" }]).client, sent, board)).reading).toBeNull();
  });
});
