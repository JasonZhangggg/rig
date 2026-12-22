import { describe, expect, it } from "vitest";
import { cardLive, type Reading } from "../src";

const r = (name: string, type: Reading["type"], value: number): Reading => ({ id: name, part: "gpu", name, type, value });
const plugs = [{ id: "power-1", kind: "8-pin" as const, label: "8-pin power 1" }, { id: "power-2", kind: "8-pin" as const, label: "8-pin power 2" }];

describe("the graphics card as it runs now", () => {
  it("reads its core, hot spot and memory, each against its own limit", () => {
    const live = cardLive([r("GPU Core", "temperature", 62.4), r("GPU Hot Spot", "temperature", 74), r("GPU Memory Junction", "temperature", 70)], { coreLimit: 83, maker: "NVIDIA" });
    expect(live.temps).toEqual([
      { key: "core", label: "Core", short: "Core", temp: 62, limit: 83, hot: 77 },
      { key: "hotspot", label: "Hot spot", short: "Hot spot", temp: 74, limit: 105, hot: 102 },
      { key: "memory", label: "Video memory", short: "Memory", temp: 70, limit: 110, hot: 100 },
    ]);
  });

  it("gives each fan's speed, and stopped fans as zero", () => {
    expect(cardLive([r("GPU Fan 1", "fan", 1902.4), r("GPU Fan 2", "fan", 1880)]).fans).toEqual([1902, 1880]);
    expect(cardLive([r("GPU Fan 1", "fan", 0)]).fans).toEqual([0]);
  });

  it("says what it draws against what its plugs and the slot can give", () => {
    expect(cardLive([r("GPU Package", "power", 210.2)], { plugs }).power).toEqual({ watts: 210, limit: 375, plugs: ["power-1", "power-2"] });
    expect(cardLive([r("GPU Package", "power", 210)]).power).toEqual({ watts: 210, plugs: [] });
  });

  it("says when the card runs on fewer lanes than it can use, and calls a slower link at idle normal", () => {
    expect(cardLive([], { link: { lanes: 8, maxLanes: 16, gen: 4, maxGen: 4 } }).link).toMatchObject({ words: "PCIe 4.0 x8", slow: true });
    expect(cardLive([], { link: { lanes: 16, maxLanes: 16, gen: 4, maxGen: 4 } }).link).toEqual({ words: "PCIe 4.0 x16", slow: false, says: "On all 16 lanes, its full speed." });
    expect(cardLive([], { link: { lanes: 16, maxLanes: 16, gen: 1, maxGen: 4 } }).link?.says).toBe("On all 16 lanes. Cards slow the link while idle to save power, up to PCIe 4.0 under load.");
  });

  it("is empty for a card that reports nothing", () => {
    expect(cardLive([])).toEqual({ temps: [], fans: [] });
  });
});
