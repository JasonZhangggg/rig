// How Storage draws each drive, and in what order.
import { describe, expect, it } from "vitest";
import { driveFill, driveShape, isTight, rackOrder, type DriveMap } from "../src";

const drive = (o: Partial<DriveMap> = {}): DriveMap => ({ model: "Drive", sizeGb: 1000, media: "ssd", external: false, volumes: ["D:"], fills: [], health: { sev: "ok", text: "Healthy" }, ...o } as DriveMap);
const filled = (used: number, free: number) => drive({ fills: [{ kind: "games", label: "Games", gb: used }, { kind: "free", label: "Free", gb: free }] as DriveMap["fills"] });

describe("a drive's shape", () => {
  it("is the drive's own", () => {
    expect(driveShape(drive({ media: "nvme" }))).toBe("m2");
    expect(driveShape(drive({ media: "nvme", optane: "module" }))).toBe("short");
    expect(driveShape(drive())).toBe("s25");
    expect(driveShape(drive(), "M.2")).toBe("m2");
    expect(driveShape(drive({ media: "hdd" }))).toBe("s35");
    expect(driveShape(drive({ media: "hdd" }), "2.5 inch")).toBe("s25");
  });
  it("tells a stick from a drive on a cable by its size", () => {
    expect(driveShape(drive({ external: true, media: "unknown", sizeGb: 64 }))).toBe("stick");
    expect(driveShape(drive({ external: true, media: "unknown", sizeGb: 2000 }))).toBe("usb");
    expect(driveShape(drive({ external: true, media: "ssd", sizeGb: 250 }))).toBe("usb");
  });
});

describe("how full a drive is", () => {
  it("is its used share, tight under a tenth free", () => {
    expect(driveFill(filled(750, 250))).toBe(0.75);
    expect(isTight(filled(750, 250))).toBe(false);
    expect(isTight(filled(950, 50))).toBe(true);
  });
  it("isn't said of a drive that holds no files", () => {
    expect(driveFill(drive())).toBeUndefined();
    expect(driveFill({ ...filled(1, 9), optane: "module" })).toBeUndefined();
    expect(isTight(drive())).toBe(false);
  });
});

it("puts a failing drive first and leaves the others in Windows' order", () => {
  const bad = drive({ health: { sev: "bad", text: "May be failing" } as DriveMap["health"] });
  expect(rackOrder([drive(), drive(), bad, drive()])).toEqual([2, 0, 1, 3]);
});
