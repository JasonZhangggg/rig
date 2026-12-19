// The 3D PC is drawn from what Rig knows of it: its card or none, its board, the board's layout from its manual, and picks.
import { describe, expect, it } from "vitest";
import { buildPC, pcBuild, type BoardLayout, type Snapshot } from "../src";
import { fixtures } from "../src/demo";

const quiet: Snapshot = { at: 0, elevated: true, sensors: [] };
const atlas = () => buildPC(structuredClone(fixtures.atlas.inv), quiet, null);

describe("the build the 3D view draws", () => {
  it("draws no graphics card on a desktop with only the processor's own graphics", () => {
    const pc = atlas();
    pc.board = { ...pc.board!, gpu: undefined };
    expect(pcBuild(pc).gpu).toBeUndefined();
  });

  it("draws the card Windows names, sized for its chip, and the one the person picked", () => {
    const pc = atlas();
    expect(pcBuild(pc).gpu).toMatchObject({ model: pc.board!.gpu, source: "estimated" });
    expect(pcBuild({ ...pc, picks: { gpu: "msi-ventus2x-4070s-oc" } }).gpu).toMatchObject({ source: "picked" });
  });

  it("draws the board by its own name, and by its manual's layout when Rig has read it", () => {
    const pc = atlas();
    pc.parts!.motherboard = { ...pc.parts!.motherboard, maker: "ASUSTeK COMPUTER INC.", model: "PRIME B650M-A II" };
    expect(pcBuild(pc).board).toMatchObject({ form: "matx", source: "estimated" });
    const layout: BoardLayout = { maker: "ASUS", model: "PRIME B650M-A II", page: 12, reading: { board: [0, 0, 1000, 1000], form: "matx", items: [] } };
    expect(pcBuild(pc, layout).board.source).toBe("detected");
  });

  it("draws the case the person picked", () => {
    expect(pcBuild({ ...atlas(), picks: { case: "fractal-north" } }).case).toMatchObject({ model: "Fractal Design North", source: "picked" });
  });
});
