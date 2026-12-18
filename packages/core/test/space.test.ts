import { describe, expect, it } from "vitest";
import { buildPC, driveMaps, roomWords, spaceText, type Disk, type Volume } from "../src";
import { fixtures } from "../src/demo";

// A drive sold as 2 TB holds 2,000,000,000,000 bytes. Windows counts 1024³ bytes to a gigabyte, so File Explorer
// shows it as 1.81 TB, and its one volume as about 1,862 GB.
const twoTb: Disk = { model: "Samsung SSD 990 PRO 2TB", sizeGb: 2000, media: "nvme", status: "healthy", number: 0 };
const c = (freeGb: number): Volume => ({ letter: "C:", sizeGb: 1862.9, freeGb, disk: 0 });
const pcWith = (freeGb: number) => buildPC({ ...fixtures.atlas.inv, disks: [twoTb], volumes: [c(freeGb)] }, null, null);

describe("drive space, the way File Explorer shows it", () => {
  it("gives a 2 TB drive's size as Windows does on My PC, and keeps the box size in its name", () => {
    const pc = pcWith(900);
    const specs = Object.fromEntries(pc.parts?.ssd?.specs ?? []);
    expect(specs.Size).toBe("1.8 TB");
    expect(pc.stats!.find((s) => s.label === "Storage")!.note).toBe("963 GB of 1.8 TB used");
    expect(pc.parts?.ssd?.name).toMatch(/2 TB/);
  });

  it("works out how full a drive is from its size and its used space in the same units", () => {
    const [map] = driveMaps({ disks: [twoTb], volumes: [c(931)] }, null);
    // Half of the volume is used, and the bar on Overview says so rather than 47%.
    expect(Math.round((map.usedGb! / map.sizeGb) * 100)).toBe(50);
  });

  it("writes small amounts of free space to a tenth, so a nearly full drive doesn't read as 1 GB", () => {
    expect(spaceText(0.6)).toBe("0.6 GB");
    expect(roomWords({ count: 0, freeGb: 0.6, spareGb: 0.6, big: true, ref: { name: "Cyberpunk 2077", gb: 70 } }).detail).toMatch(/^0\.6 GB free/);
  });

  it("switches to terabytes where Windows does, with no four-digit gigabytes", () => {
    expect(spaceText(931.5)).toBe("932 GB");
    expect(spaceText(1000)).toBe("0.98 TB");
    expect(spaceText(3726)).toBe("3.6 TB");
  });
});
