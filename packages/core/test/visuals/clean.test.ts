import { describe, expect, it } from "vitest";
import { buildVisual, cleanVisuals, type ShownVisual } from "../../src";
import { pcData, windows } from "./pc";

describe("visuals in a saved chat", () => {
  it("come back as they were saved", async () => {
    const points = windows("2026-11-17T12:00", "2026-11-17T18:00", { gpu: 60 });
    const built = await buildVisual({ what: "readings" }, await pcData({ points }));
    if ("none" in built) throw new Error(built.none);
    const saved: ShownVisual[] = [{ at: 12, visual: built.visual }];
    expect(cleanVisuals(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });

  it("leaves out one a newer Rig drew, or one that's damaged, and keeps the rest", () => {
    const good = { at: 0, visual: { kind: "table", title: "Drives", head: ["Drive"], rows: [["C:"]] } };
    expect(cleanVisuals([{ at: 0, visual: { kind: "hologram", title: "New" } }, { at: 0, visual: { kind: "lines", title: "Half" } }, { at: "x", visual: good.visual }, good, null])).toEqual([good]);
    expect(cleanVisuals(undefined)).toEqual([]);
  });
});
