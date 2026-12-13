import { describe, expect, it } from "vitest";
import { cleanFacts, FACT_TEXT_MAX, factPages, factText, findDiagrams, manualLines, MANUAL_PAGE_CHARS } from "../src";
import { renderSampleManual, sampleBoardFacts, sampleBoardManual } from "../src/demo";

describe("the sample manual's facts", () => {
  const { pages } = renderSampleManual(sampleBoardManual("MSI", "MAG B650 TOMAHAWK WIFI"));
  const on = (n: number) => pages.find((p) => p.n === n)!.text;

  it("prints each fact on the page it names", () => {
    expect(on(sampleBoardFacts.maxMemoryGb.page)).toContain("up to 192 GB");
    expect(on(sampleBoardFacts.memoryOrder.page)).toContain("Fill A2 first, then B2.");
    expect(on(sampleBoardFacts.m2Slots.page)).toMatch(/M2_1[\s\S]*M2_2[\s\S]*M2_3/);
    expect(on(sampleBoardFacts.m2Slots.page)).toContain("Shares lanes with PCI_E2");
    expect(on(sampleBoardFacts.fanHeaders.page)).toContain("Liquid cooler pump, 3 A");
    expect(on(sampleBoardFacts.flashback.page)).toContain("BIOS FLASHBACK");
  });

  it("agrees with the real board: three M.2 slots", () => {
    expect(on(3)).toContain("3 M.2 slots");
    expect(on(4)).toContain("M2_3");
    expect(sampleBoardFacts.m2Slots.value.map((s) => s.name)).toEqual(["M2_1", "M2_2", "M2_3"]);
  });

  it("reads the spec and slot pages, within three pages of text", () => {
    expect(factPages({ diagrams: findDiagrams(pages) })).toEqual([3, 7, 8, 10]);
    const long = [1, 2, 3, 4].map((n) => ({ n, text: "x".repeat(MANUAL_PAGE_CHARS) }));
    const sent = factText(long);
    expect(sent.map((p) => p.n)).toEqual([1, 2, 3]);
    expect(sent.reduce((n, p) => n + p.text.length, 0)).toBeLessThanOrEqual(FACT_TEXT_MAX);
  });
});

describe("a reading's facts", () => {
  it("keeps each fact on a page it was sent, with values in range", () => {
    const r = cleanFacts({
      maxMemoryGb: [192, 3],
      memoryOrder: [["DIMM_A2", "dimmb2", "A1", "B1"], 7],
      m2Slots: [[["M2_1", "cpu", []], ["m2_2", "chipset", ["SATA5", "SATA6"]], ["", "cpu"]], 8],
      fanHeaders: [[["CPU_FAN1", 2], ["PUMP_FAN1", 3], ["SYS_FAN1", 99]], 10],
      flashback: [true, 42],
    }, [3, 7, 8, 10]);
    expect(r).toEqual({
      maxMemoryGb: { value: 192, page: 3 },
      memoryOrder: { value: ["A2", "B2", "A1", "B1"], page: 7 },
      m2Slots: { value: [{ name: "M2_1", from: "cpu" }, { name: "M2_2", from: "chipset", shares: ["SATA5", "SATA6"] }], page: 8 },
      fanHeaders: { value: [{ name: "CPU_FAN1", amps: 2 }, { name: "PUMP_FAN1", amps: 3 }], page: 10 },
    });
    expect(cleanFacts({ maxMemoryGb: [99999, 3] }, [3])).toBeNull();
    expect(cleanFacts("nothing", [3])).toBeNull();
  });

  it("lists each M.2 drive slot once, without the Wi-Fi card's slot", () => {
    const r = cleanFacts({ m2Slots: [[["M2_1", "cpu", []], ["m2_1", "cpu", []], ["M2_WIFI", "", []], ["M.2 Key E", "", []], ["M2_2", "chipset", ["SATA2"]]], 8] }, [8]);
    expect(r?.m2Slots?.value.map((s) => s.name)).toEqual(["M2_1", "M2_2"]);
    expect(cleanFacts({ m2Slots: [[["WIFI_M2", "", []]], 8] }, [8])).toBeNull();
  });

  it("gives each part's page its lines from the manual", () => {
    expect(manualLines("memory", sampleBoardFacts)).toEqual([{ text: "Fill A2 first, then B2.", page: 7 }, { text: "Takes up to 192 GB.", page: 3 }]);
    expect(manualLines("storage", sampleBoardFacts)).toEqual([{ text: "3 M.2 slots. M2_3 shares lanes with PCI_E2, so using it slows them.", page: 8 }]);
    expect(manualLines("fans", sampleBoardFacts)).toEqual([{ text: "5 fan headers: CPU_FAN, CHA_FAN1, CHA_FAN2 and CHA_FAN3 at 1 A, PUMP_FAN at 3 A.", page: 10 }]);
    expect(manualLines("board", sampleBoardFacts)).toEqual([{ text: "Can update its BIOS from a USB stick with no processor fitted (BIOS Flashback).", page: 3 }]);
    expect(manualLines("memory", {})).toEqual([]);
  });
});
