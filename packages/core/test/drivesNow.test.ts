import { describe, expect, it } from "vitest";
import { driveLink, drivesNow, shortDriveName } from "../src/drivesNow";
import type { BoardShape } from "../src/build";
import type { DriveMap } from "../src/model";

const drive = (over: Partial<DriveMap>): DriveMap => ({ model: "Samsung SSD 990 PRO 2TB", media: "nvme", sizeGb: 1863, soldGb: 2000, volumes: [], system: false, fills: [], health: { sev: "ok", text: "Healthy" }, unknown: [], ...over });
const board = { w: 244, h: 305, items: [
  { id: "m2a", name: "M2_1", label: "M.2 slot", kind: "m2", u: 40, v: 60, w: 80, h: 22 },
  { id: "m2b", name: "M2_2", label: "M.2 slot", kind: "m2", u: 40, v: 150, w: 80, h: 22 },
] } as unknown as BoardShape;

describe("drivesNow", () => {
  it("names drives the way a person reads them", () => {
    expect(shortDriveName(drive({}))).toBe("990 PRO 2 TB");
    expect(shortDriveName(drive({ model: "ST4000DM004-2U9104", media: "hdd", soldGb: 4000 }))).toBe("4 TB hard drive");
    expect(shortDriveName(drive({ model: "WD_BLACK SN850X 1000GB", soldGb: 1000 }))).toBe("WD_BLACK SN850X 1 TB");
  });

  it("places each inside drive, Windows' drive in the first slot, and leaves USB drives out", () => {
    const now = drivesNow([
      drive({ model: "Crucial P3 1TB", soldGb: 1000 }),
      drive({ system: true, temp: 44, lifeLeft: 98 }),
      drive({ model: "ST4000DM004-2U9104", media: "hdd", soldGb: 4000 }),
      drive({ model: "SanDisk Extreme", external: true }),
    ], board);
    expect(now.map((d) => [d.short, d.slot, d.index])).toEqual([["P3 1 TB", "M2_2", 0], ["990 PRO 2 TB", "M2_1", 1], ["4 TB hard drive", "Drive bay", 2]]);
    expect(now[1]).toMatchObject({ temp: 44, lifeLeft: 98, limit: 80, slotGuessed: true });
    expect(now[2].limit).toBe(60);
  });

  it("calls a link slow only when it runs below what the drive can use", () => {
    expect(driveLink({ lanes: 4, maxLanes: 4, gen: 4, maxGen: 4 }, "990 PRO")).toEqual({ text: "PCIe 4.0 x4" });
    const gen = driveLink({ lanes: 4, maxLanes: 4, gen: 3, maxGen: 4 }, "990 PRO");
    expect(gen.slow).toMatchObject({ now: "PCIe 3.0", best: "4.0" });
    expect(gen.slow?.why).toMatch(/^990 PRO runs at PCIe 3\.0, though it can run at PCIe 4\.0/);
    expect(driveLink({ lanes: 2, maxLanes: 4, gen: 4, maxGen: 4 }, "990 PRO").slow).toMatchObject({ now: "x2", best: "x4" });
  });

  it("works without a board layout or a link", () => {
    const [d] = drivesNow([drive({})]);
    expect(d.slot).toBeUndefined();
    expect(d.link).toBeUndefined();
  });
});

// From a stress test: each of these showed a wrong or made-up figure.
describe("drivesNow, honest about what it can't know", () => {
  const gen4 = { ...board, source: "detected", items: board.items.map((i) => ({ ...i, spec: { gen: 4, lanes: 4 } })) } as unknown as BoardShape;

  it("doesn't call a PCIe 5.0 drive slow in a slot that only runs PCIe 4.0", () => {
    const [d] = drivesNow([drive({ model: "Crucial T705 2TB", system: true, link: { lanes: 4, maxLanes: 4, gen: 4, maxGen: 5 } })], gen4);
    expect(d.link).toEqual({ text: "PCIe 4.0 x4", top: true });
  });

  it("names both the generation and the lanes when it's short of both, and gives no figure for how much slower", () => {
    const s = driveLink({ lanes: 2, maxLanes: 4, gen: 3, maxGen: 4 }, "990 PRO").slow!;
    expect(s).toMatchObject({ now: "PCIe 3.0 x2", best: "4.0 x4" });
    expect(driveLink({ lanes: 1, maxLanes: 4, gen: 4, maxGen: 4 }, "990 PRO").slow!.why).not.toMatch(/halves/);
  });

  it("gives no slot on a board Rig only guessed, and makes up no slot past the board's own", () => {
    const guess = { ...gen4, source: "generic" } as BoardShape;
    expect(drivesNow([drive({ system: true })], guess)[0].slot).toBeUndefined();
    const four = drivesNow([1, 2, 3].map((n) => drive({ model: `Drive ${n} 1TB`, soldGb: 1000 })), gen4);
    expect(four.map((d) => d.slot)).toEqual(["M2_1", "M2_2", "probably on a card"]);
  });

  it("says the slot is a guess even for one NVMe drive, when the board has more than one M.2 slot", () => {
    expect(drivesNow([drive({ system: true })], gen4)[0].slotGuessed).toBe(true);
  });

  it("tells two drives of the same model apart, and gives neither a temperature that may be the other's", () => {
    const now = drivesNow([drive({ system: true, temp: 41 }), drive({ temp: 41 })], gen4);
    expect(now.map((d) => d.short)).toEqual(["990 PRO 2 TB in M2_1", "990 PRO 2 TB in M2_2"]);
    expect(now.map((d) => d.temp)).toEqual([undefined, undefined]);
  });
});
