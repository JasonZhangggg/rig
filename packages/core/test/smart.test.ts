// What a SATA drive's own SMART attributes tell Rig, and what the Storage page then shows for it.
import { describe, expect, it } from "vitest";
import { buildPC, smartFacts, type Disk, type Inventory, type SmartAttribute } from "../src";
import atlas from "../src/demo/fixtures/atlas.inventory.json";

const a = (id: number, current: number, raw: number, worst = current): SmartAttribute => ({ id, current, worst, raw });

/** A Crucial MX500 500 GB with 55% life left, as CrystalDiskInfo read it on a real PC (written counted in decimal GB). */
const mx500: SmartAttribute[] = [
  a(1, 100, 0), a(5, 100, 0), a(9, 100, 12_242), a(12, 100, 10_305), a(171, 100, 0), a(172, 100, 0), a(173, 55, 676), a(174, 100, 237),
  a(180, 0, 45), a(183, 100, 0), a(184, 100, 0), a(187, 100, 0), a(194, 66, (58 * 2 ** 32) + (22 * 2 ** 16) + 34, 54), a(196, 100, 0),
  a(197, 100, 0), a(198, 100, 0), a(199, 100, 0), a(202, 55, 45), a(206, 100, 0), a(210, 100, 0), a(246, 100, 84_291_015_625),
  a(247, 100, 2_633_000_000), a(248, 100, 9_000_000_000),
];

describe("a SATA drive's SMART attributes", () => {
  it("reads a Crucial MX500's life left, writes, hours, power-ons and power losses", () => {
    expect(smartFacts({ model: "CT500MX500SSD1", media: "ssd", smart: mx500 })).toEqual({
      lifeLeft: 55, writtenTb: 43.2, powerOnHours: 12_242, powerCycles: 10_305, unsafeShutdowns: 237,
    });
  });

  it("reads Samsung's and Intel's own counters in their own units", () => {
    expect(smartFacts({ model: "Samsung SSD 870 EVO 1TB", media: "ssd", smart: [a(177, 97, 31), a(241, 99, 39_062_500_000), a(242, 99, 19_531_250_000)] }))
      .toEqual({ lifeLeft: 97, writtenTb: 20, readTb: 10 });
    // Intel counts in 32 MiB.
    expect(smartFacts({ model: "INTEL SSDSC2KW256G8", media: "ssd", smart: [a(233, 90, 0), a(241, 100, 100_000)] }))
      .toEqual({ lifeLeft: 90, writtenTb: 3.4 });
  });

  it("leaves out what means different things on different drives", () => {
    // 233 is NAND writes on SanDisk and Kingston, 177 a wear spread on others, 174 and 192 counted differently by each maker.
    const other = smartFacts({ model: "SanDisk SSD PLUS 1000GB", media: "ssd", smart: [a(9, 100, 500), a(233, 100, 12_000), a(177, 100, 3), a(174, 100, 9), a(192, 100, 9), a(241, 100, 12_000)] });
    expect(other).toEqual({ powerOnHours: 500 });
    // 231 is life left on most SSDs, but a temperature on some hard drives.
    expect(smartFacts({ model: "KINGSTON SA400S37480G", media: "ssd", smart: [a(231, 88, 0)] })).toEqual({ lifeLeft: 88 });
    expect(smartFacts({ model: "ST2000DM008-2FR102", media: "hdd", smart: [a(9, 100, 30_000), a(231, 40, 0), a(202, 100, 0)] })).toEqual({ powerOnHours: 30_000 });
    // A normalized value past 100 is no percentage.
    expect(smartFacts({ model: "CT500MX500SSD1", media: "ssd", smart: [a(202, 253, 0)] })).toEqual({});
  });

  it("keeps the hours in the counter's low four bytes, where some drives put other figures in the top two", () => {
    expect(smartFacts({ model: "X", media: "ssd", smart: [a(9, 100, 7 * 2 ** 32 + 1_000)] })).toEqual({ powerOnHours: 1_000 });
  });
});

describe("the Storage page for a drive that reports only SMART", () => {
  const inv = (): Inventory => ({
    ...structuredClone(atlas),
    disks: [
      { model: "0X331111900329A0SEA000050000001T00025000", sizeGb: 960, media: "nvme", number: 0, pciVendor: "1bb1", healthPercent: 99, writtenTb: 7.6, readTb: 6.8, powerOnHours: 42_356, status: "healthy" },
      { model: "CT500MX500SSD1", sizeGb: 500, media: "ssd", number: 1, status: "healthy", smart: mx500 },
    ],
    volumes: [{ letter: "C:", sizeGb: 893, freeGb: 400, disk: 0 }, { letter: "D:", sizeGb: 465, freeGb: 200, disk: 1 }],
  } as Inventory);

  it("shows life left, writes and hours, and stops saying the drive doesn't report them", () => {
    const [nvme, sata] = buildPC(inv(), null, null).drives!;
    expect(nvme).toMatchObject({ model: "Seagate NVMe SSD 960 GB", lifeLeft: 99, writtenTb: 7.6, readTb: 6.8, powerOnHours: 42_356 });
    expect(nvme.unknown).toEqual([]);
    expect(sata).toMatchObject({ model: "Crucial MX500 500 GB", lifeLeft: 55, writtenTb: 43.2, powerOnHours: 12_242, powerCycles: 10_305, unsafeShutdowns: 237, health: { sev: "ok", text: "Healthy" } });
    expect(sata.unknown).toEqual([]);
  });

  it("keeps a figure the drive's other counters gave", () => {
    const i = inv();
    (i.disks[1] as Disk).powerOnHours = 12_300;
    expect(buildPC(i, null, null).drives![1].powerOnHours).toBe(12_300);
  });
});
