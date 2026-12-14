// The motherboard's temperature, and the board's sensor inputs with nothing wired to them. The sample values are an
// MSI Z370 board's Super I/O chip: one input follows the processor, one is the board, two have nothing on them.
import { describe, expect, it } from "vitest";
import { buildPC, HistoryWindow, recorded, type Sensor, type Snapshot } from "../src";
import { fixtures } from "../src/demo";

const atlas = () => structuredClone(fixtures.atlas.inv);
const t = (hw: Sensor["hw"], name: string, value: number, min = value, max = value): Sensor => ({ id: `/${hw}/${name}`, hw, hwName: hw === "board" ? "Nuvoton NCT6795D" : hw, type: "temperature", name, value, min, max });
const parts = [t("cpu", "CPU Package", 47, 29, 52), t("gpu", "GPU Core", 30, 28, 30), t("storage", "Temperature", 34, 32, 36)];
const snap = (board: Sensor[]): Snapshot => ({ at: 0, elevated: true, sensors: [...parts, ...board] });
const msi = [t("board", "CPU Core", 46, 29, 52), t("board", "Temperature #2", 30, 30, 31), t("board", "Temperature #3", 3), t("board", "Temperature #4", 16)];

describe("the motherboard's temperature", () => {
  it("isn't the board's input that follows the processor", () => {
    const pc = buildPC(atlas(), snap(msi), null);
    expect(pc.parts!.motherboard.temp).toBe(30);
  });

  it("shows none when the only board inputs follow the processor or the power parts", () => {
    const pc = buildPC(atlas(), snap([t("board", "CPU Core", 46, 29, 52), t("board", "VRM MOS", 50, 40, 55)]), null);
    expect(pc.parts!.motherboard.temp).toBeUndefined();
  });

  it("still takes an input the board names as its own", () => {
    const pc = buildPC(atlas(), snap([t("board", "CPU", 46, 29, 52), t("board", "System", 33, 31, 34)]), null);
    expect(pc.parts!.motherboard.temp).toBe(33);
  });

  it("logs the board's own reading in the history, not the processor's", () => {
    const w = new HistoryWindow(0);
    w.add(snap(msi));
    expect(w.point().board).toBe(30);
  });
});

describe("board inputs with nothing wired to them", () => {
  it("aren't listed as readings", () => {
    const pc = buildPC(atlas(), snap(msi), null);
    const board = pc.readings!.filter((r) => r.part === "motherboard" && r.type === "temperature").map((r) => `${r.name}: ${r.value}`);
    expect(board).toEqual(["CPU Core: 46", "Temperature #2: 30"]);
  });

  it("are still listed while they move, or when they're near the other parts' temperatures", () => {
    const pc = buildPC(atlas(), snap([t("board", "Temperature #3", 16, 15, 18), t("board", "Temperature #4", 27)]), null);
    expect(pc.readings!.filter((r) => r.part === "motherboard").map((r) => r.name)).toEqual(["Temperature #3", "Temperature #4"]);
  });

  it("drop out of a day's log too", () => {
    const sensors = [...parts, ...msi].map(({ id, hw, hwName, type, name }) => ({ id, hw, hwName, type, name }));
    const samples = [0, 1, 2].map((i) => ({ t: i * 1000, all: [47 + i, 30, 34, 46 + i, 30 + (i % 2), 3, 16] }));
    const names = recorded({ samples, sensors }).sensors.filter((s) => s.part === "motherboard").map((s) => s.name);
    expect(names).toEqual(["CPU Core", "Temperature #2"]);
  });
});
