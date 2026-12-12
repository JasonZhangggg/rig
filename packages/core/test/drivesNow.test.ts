import { describe, expect, it } from "vitest";
import { driveLink, drivesNow, shortDriveName } from "../src/drivesNow";
import type { BoardShape } from "../src/build";
import type { DriveMap } from "../src/model";

const drive = (over: Partial<DriveMap>): DriveMap => ({ model: "Samsung SSD 990 PRO 2TB", media: "nvme", sizeGb: 2000, volumes: [], system: false, fills: [], health: { sev: "ok", text: "Healthy" }, unknown: [], ...over });
const board = { w: 244, h: 305, items: [
  { id: "m2a", name: "M2_1", label: "M.2 slot", kind: "m2", u: 40, v: 60, w: 80, h: 22 },
  { id: "m2b", name: "M2_2", label: "M.2 slot", kind: "m2", u: 40, v: 150, w: 80, h: 22 },
] } as unknown as BoardShape;

describe("drivesNow", () => {
  it("names drives the way a person reads them", () => {
    expect(shortDriveName(drive({}))).toBe("990 PRO 2 TB");
    expect(shortDriveName(drive({ model: "ST4000DM004-2U9104", media: "hdd", sizeGb: 4000 }))).toBe("4 TB hard drive");
    expect(shortDriveName(drive({ model: "WD_BLACK SN850X 1000GB", sizeGb: 1000 }))).toBe("WD_BLACK SN850X 1 TB");
  });

  it("places each inside drive, Windows' drive in the first slot, and leaves USB drives out", () => {
    const now = drivesNow([
      drive({ model: "Crucial P3 1TB", sizeGb: 1000 }),
      drive({ system: true, temp: 44, lifeLeft: 98 }),
      drive({ model: "ST4000DM004-2U9104", media: "hdd", sizeGb: 4000 }),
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
    expect(gen.slow?.why).toMatch(/^990 PRO runs at PCIe 3\.0 but can run at PCIe 4\.0/);
    expect(driveLink({ lanes: 2, maxLanes: 4, gen: 4, maxGen: 4 }, "990 PRO").slow).toMatchObject({ now: "x2", best: "x4" });
  });

  it("works without a board layout or a link", () => {
    const [d] = drivesNow([drive({})]);
    expect(d.slot).toBeUndefined();
    expect(d.link).toBeUndefined();
  });
});
