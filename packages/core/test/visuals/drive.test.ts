import { describe, expect, it } from "vitest";
import { buildVisual, driveMaps, type Inventory, type SpaceVisual, type StorageScan, type VisualData } from "../../src";
import { NOW, pcData } from "./pc";

const scan = (at = NOW): StorageScan => ({
  at, running: false,
  volumes: [
    { letter: "C:", fills: [{ kind: "windows", gb: 40 }, { kind: "files", gb: 500, top: [{ name: "Videos", gb: 300 }, { name: "<b>Downloads</b>", gb: 100 }, { name: "Pictures", gb: 50 }, { name: "Music", gb: 20 }] }, { kind: "apps", gb: 90 }] },
  ],
});
const disks = (free = 300): Pick<Inventory, "disks" | "volumes"> => ({
  disks: [{ model: "Samsung SSD 990 PRO 1TB", sizeGb: 1000, media: "nvme", number: 0 }, { model: "ST4000DM004", sizeGb: 4000, media: "hdd", number: 1 }],
  volumes: [{ letter: "C:", label: "Windows", sizeGb: 930, freeGb: free, disk: 0 }, { letter: "D:", label: "Games", sizeGb: 3725, freeGb: 100, disk: 1 }],
});
const withDrives = async (drives: VisualData["view"]["drives"]) => { const d = await pcData(); return { ...d, view: { ...d.view, drives } }; };
async function shown(drive: string | undefined, d: VisualData) {
  const b = await buildVisual({ what: "drive", drive }, d);
  if ("none" in b) throw new Error(b.none);
  return { v: b.visual as SpaceVisual, says: b.says };
}

describe("what fills a drive", () => {
  it("has each kind of thing largest first, with the biggest named and what Rig couldn't sort at the end", async () => {
    const { v, says } = await shown("c", await withDrives(driveMaps(disks(), scan())));
    expect(v).toMatchObject({ title: "C: drive", sub: "Samsung 990 PRO 1 TB", free: 300, total: 930 });
    expect(v.parts.map((p) => [p.name, p.gb])).toEqual([["Your files", 500], ["Apps", 90], ["Windows", 40]]);
    expect(v.parts[0].top?.map((t) => t.name)).toEqual(["Videos", "<b>Downloads</b>", "Pictures"]);
    expect(v.note).toBeUndefined();
    expect(says).toContain("300 GB free of 930 GB");
  });

  it("says what's left over is everything else", async () => {
    const { v } = await shown("C:", await withDrives(driveMaps(disks(200), scan())));
    expect(v.parts.at(-1)).toEqual({ name: "Everything else", gb: 100 });
  });

  it("picks the fullest when no drive is named", async () => {
    expect((await shown(undefined, await withDrives(driveMaps(disks(), scan())))).v.title).toBe("D: drive");
  });

  it("shows only used and free before Rig has looked through it, and says how to start that", async () => {
    const { v } = await shown("D", await withDrives(driveMaps(disks(), scan())));
    expect(v.parts).toEqual([{ name: "In use", gb: 3625 }]);
    expect(v.note).toMatch(/hasn't looked through this drive yet.*press Measure again/);
    expect((await shown("D", await withDrives(driveMaps(disks(), { at: NOW, running: true, volumes: [] })))).v.note).toMatch(/is looking through this drive now/);
  });

  it("works from what Windows says alone when the PC's view has no drives", async () => {
    const { v } = await shown("C", await withDrives(undefined));
    expect(v.parts.map((p) => p.name)).toEqual(["In use"]);
  });

  it("says when an old look is what's shown", async () => {
    expect((await shown("C", await withDrives(driveMaps(disks(), scan(NOW - 20 * 864e5))))).v.note).toBe("Rig last looked through this drive on Wed, Oct 28.");
  });

  it("says a drive isn't there, and which are", async () => {
    const b = await buildVisual({ what: "drive", drive: "F:" }, await withDrives(driveMaps(disks(), scan())));
    expect(b).toMatchObject({ none: "This PC has no F: drive.", hint: expect.stringContaining("C:, 300 GB free of 930 GB; D:, 100 GB free") });
    expect(await buildVisual({ what: "drive" }, await withDrives([]))).toMatchObject({ none: expect.stringMatching(/hasn't read this PC's drives yet/) });
  });
});
