// What a drive is called on screen: its model, unless the drive gave Windows a serial-like string instead.
import { describe, expect, it } from "vitest";
import { buildPC, driveName, type Inventory, type Snapshot } from "../src";
import atlas from "../src/demo/fixtures/atlas.inventory.json";

describe("a drive's name on screen", () => {
  it("names a drive that gives Windows a serial for its model by its kind", () => {
    expect(driveName({ model: "0X331111900329A0SEA000050000001T00025000", media: "nvme" })).toBe("NVMe SSD");
    expect(driveName({ model: "0x5002538e40a1b2c3", media: "ssd" })).toBe("SATA SSD");
    expect(driveName({ model: "3313412312321231231233", media: "hdd" })).toBe("Hard drive");
    expect(driveName({ model: "", media: "unknown" })).toBe("Drive");
  });

  it("names the maker of such an NVMe drive from its controller, when the controller's maker makes the drive", () => {
    const serial = "0X331111900329A0SEA000050000001T00025000";
    expect(driveName({ model: serial, media: "nvme", pciVendor: "1bb1" })).toBe("Seagate NVMe SSD");
    expect(driveName({ model: serial, media: "nvme", pciVendor: "144D" })).toBe("Samsung NVMe SSD");
    // Phison's id is on many brands' drives, and Intel's on its RAID controllers, so neither names a maker.
    expect(driveName({ model: serial, media: "nvme", pciVendor: "1987" })).toBe("NVMe SSD");
    expect(driveName({ model: serial, media: "nvme", pciVendor: "8086" })).toBe("NVMe SSD");
    // A real model keeps its own name.
    expect(driveName({ model: "WD_BLACK SN850X 2000GB", media: "nvme", pciVendor: "15b7" })).toBe("WD_BLACK SN850X 2000GB");
  });

  it("keeps a real model, short maker codes included", () => {
    expect(driveName({ model: "Samsung SSD 990 PRO 2TB", media: "nvme" })).toBe("Samsung SSD 990 PRO 2TB");
    expect(driveName({ model: "ST4000DM004", media: "hdd" })).toBe("ST4000DM004");
    expect(driveName({ model: "  CT1000MX500SSD1 ", media: "unknown" })).toBe("CT1000MX500SSD1");
    expect(driveName({ model: "WDS500G2B0A-00SM50", media: "ssd" })).toBe("WDS500G2B0A-00SM50");
  });
});

describe("a drive's readings", () => {
  it("carry the drive's name as it shows elsewhere, not the serial it gives Windows", () => {
    const serial = "0X331111900329A0SEA000050000001T00025000";
    const inv = { ...structuredClone(atlas), disks: [{ model: serial, sizeGb: 960, media: "nvme", number: 0 }, { model: "Samsung SSD 870 EVO 500GB", sizeGb: 500, media: "ssd", number: 1 }] } as Inventory;
    const snap: Snapshot = { at: Date.now(), elevated: true, sensors: [
      { id: "/nvme/0/temperature/0", hw: "storage", hwName: serial, type: "temperature", name: "Temperature", value: 41 },
      { id: "/ssd/1/temperature/0", hw: "storage", hwName: "Samsung SSD 870 EVO 500GB", type: "temperature", name: "Temperature", value: 33 },
    ] };
    const names = buildPC(inv, snap, null).readings!.filter((r) => r.part === "ssd").map((r) => r.name);
    expect(names.sort()).toEqual(["NVMe SSD Temperature", "Samsung SSD 870 EVO 500GB Temperature"]);
  });
});
