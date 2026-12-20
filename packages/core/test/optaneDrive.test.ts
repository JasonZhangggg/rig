// A PC with a small Intel Optane Memory module beside its real drives: DESKTOP-HMMU4KO's three drives and two volumes
// as its helper reported them on Dec 20, 2026. Windows runs from the Seagate NVMe drive (disk 2, C:); the Optane module
// (disk 1) has no volume of its own.
import { describe, expect, it } from "vitest";
import { buildPC, driveName, type Inventory } from "../src";
import { fixtures } from "../src/demo";

function withOptane(): Inventory {
  const inv = structuredClone(fixtures.atlas.inv);
  inv.disks = [
    { model: "CT500MX500SSD1", media: "ssd", sizeGb: 500, number: 0, status: "healthy", healthPercent: 55 },
    { model: "INTEL MEMPEK1J016GAH", media: "nvme", sizeGb: 14, number: 1, status: "healthy", healthPercent: 100, pciVendor: "8086" },
    { model: "0X331111900329A0SEA000050000001T00025000", media: "nvme", sizeGb: 960, number: 2, status: "healthy", healthPercent: 100, pciVendor: "1bb1" },
  ];
  inv.volumes = [
    { letter: "C:", disk: 2, sizeGb: 893.2, freeGb: 720 },
    { letter: "D:", label: "New Volume", disk: 0, sizeGb: 465.7, freeGb: 436.6 },
  ];
  return inv;
}

describe("a PC with an Intel Optane Memory module", () => {
  it("shows the drive Windows runs from as the PC's drive, not the first NVMe drive", () => {
    const ssd = buildPC(withOptane(), null, null).parts?.ssd;
    expect(ssd?.name).toBe("Seagate NVMe SSD 960 GB");
    expect(ssd?.specs).toContainEqual(["Free", "720 GB on C:"]);
    expect(ssd?.specs).toContainEqual(["Drive 3", "Intel Optane Memory M10, 13 GB NVMe SSD"]);
  });

  it("puts the Windows drive first on the board, not the Optane module", () => {
    const drives = buildPC(withOptane(), null, null).board?.drives ?? [];
    expect(drives.filter((d) => d.system).map((d) => d.model)).toEqual(["Seagate NVMe SSD"]);
  });

  it("names Optane Memory modules by their product and the size they were sold as", () => {
    expect(driveName({ model: "INTEL MEMPEK1J016GAH", media: "nvme", sizeGb: 14 })).toBe("Intel Optane Memory M10 16 GB");
    expect(driveName({ model: "INTEL MEMPEK1J032GA", media: "nvme", sizeGb: 29 })).toBe("Intel Optane Memory M10 32 GB");
    expect(driveName({ model: "INTEL MEMPEK1J064GA", media: "nvme", sizeGb: 58 })).toBe("Intel Optane Memory M10 64 GB");
    expect(driveName({ model: "INTEL MEMPEK1W016GA", media: "nvme", sizeGb: 14 })).toBe("Intel Optane Memory 16 GB");
    expect(driveName({ model: "INTEL MEMPEK1W032GA", media: "nvme", sizeGb: 29 })).toBe("Intel Optane Memory 32 GB");
  });
});
