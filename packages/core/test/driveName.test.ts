// What a drive is called on screen: its model, unless the drive gave Windows a serial-like string instead.
import { describe, expect, it } from "vitest";
import { buildPC, decodeDriveModel, driveName, type Inventory, type Snapshot } from "../src";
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
    expect(driveName({ model: "WD_BLACK SN850X 2000GB", media: "nvme", pciVendor: "15b7" })).toBe("WD Black SN850X 2 TB");
  });

  it("adds the size to a drive known only by its kind, when Windows gives the size", () => {
    expect(driveName({ model: "0X331111900329A0SEA000050000001T00025000", media: "nvme", pciVendor: "1bb1", sizeGb: 960 })).toBe("Seagate NVMe SSD 960 GB");
    expect(driveName({ model: "0X331111900329A0SEA000050000001T00025000", media: "nvme", sizeGb: 960 }, { size: false })).toBe("NVMe SSD");
  });
});

describe("a drive's maker and product, read from its model", () => {
  // Model strings as real drives give them to Windows, and the name Rig shows. The size is the disk's own where the
  // model doesn't say one.
  const table: [model: string, media: "nvme" | "ssd" | "hdd" | "unknown", sizeGb: number, shown: string][] = [
    ["CT500MX500SSD1", "ssd", 500, "Crucial MX500 500 GB"],
    ["  CT1000MX500SSD1 ", "unknown", 1000, "Crucial MX500 1 TB"],
    ["CT480BX500SSD1", "ssd", 480, "Crucial BX500 480 GB"],
    ["CT1000P3PSSD8", "nvme", 1000, "Crucial P3 Plus 1 TB"],
    ["CT2000T700SSD3", "nvme", 2000, "Crucial T700 2 TB"],
    ["Samsung SSD 990 PRO 2TB", "nvme", 2000, "Samsung 990 PRO 2 TB"],
    ["Samsung SSD 870 EVO 500GB", "ssd", 500, "Samsung 870 EVO 500 GB"],
    ["Samsung SSD 970 EVO Plus 1TB", "nvme", 1000, "Samsung 970 EVO Plus 1 TB"],
    ["SAMSUNG MZVLB512HBJQ-000L7", "nvme", 512, "Samsung PM981 512 GB"],
    ["MZ-V8P1T0", "nvme", 1000, "Samsung 980 PRO 1 TB"],
    ["WD_BLACK SN850X 2000GB", "nvme", 2000, "WD Black SN850X 2 TB"],
    ["WD Blue SN570 1TB", "nvme", 1000, "WD Blue SN570 1 TB"],
    ["WDC PC SN530 SDBPNPZ-512G-1014", "nvme", 512, "WD PC SN530 512 GB"],
    ["WDC WDS100T2B0A-00SM50", "ssd", 1000, "WD Blue 1 TB"],
    ["WDS500G2B0A-00SM50", "ssd", 500, "WD Blue 500 GB"],
    ["WDC WD10EZEX-08WN4A0", "hdd", 1000, "WD Blue 1 TB"],
    ["WDC WD40EFRX-68N32N0", "hdd", 4000, "WD Red 4 TB"],
    ["ST4000DM004-2U9104", "hdd", 4000, "Seagate BarraCuda 4 TB"],
    ["ST4000DM004", "hdd", 4000, "Seagate BarraCuda 4 TB"],
    ["ST2000LX001-1RG174", "hdd", 2000, "Seagate FireCuda 2 TB"],
    ["Seagate FireCuda 530 ZP1000GM30013", "nvme", 1000, "Seagate FireCuda 530 1 TB"],
    ["KINGSTON SA400S37480G", "ssd", 480, "Kingston A400 480 GB"],
    ["KINGSTON SNV2S1000G", "nvme", 1000, "Kingston NV2 1 TB"],
    ["KINGSTON SKC3000D2048G", "nvme", 2048, "Kingston KC3000 2 TB"],
    ["SK hynix PC801 HFS512GEJ9X101N", "nvme", 512, "SK hynix PC801 512 GB"],
    ["SKHynix_HFS512GDE9X081N", "nvme", 512, "SK hynix NVMe SSD 512 GB"],
    ["SHGP31-1000GM", "nvme", 1000, "SK hynix Gold P31 1 TB"],
    ["INTEL SSDPEKNW010T8", "nvme", 1000, "Intel 660p 1 TB"],
    ["INTEL SSDSC2KW256G8", "ssd", 256, "Intel 545s 256 GB"],
    ["SOLIDIGM SSDPFKNU010TZ", "nvme", 1000, "Solidigm P41 Plus 1 TB"],
    ["KXG60ZNV512G KIOXIA", "nvme", 512, "KIOXIA XG6 512 GB"],
    ["KIOXIA-EXCERIA PLUS G2 SSD", "nvme", 1000, "KIOXIA EXCERIA PLUS G2 1 TB"],
    ["TOSHIBA DT01ACA100", "hdd", 1000, "Toshiba hard drive 1 TB"],
    ["SanDisk SDSSDA240G", "ssd", 240, "SanDisk SSD Plus 240 GB"],
    ["SanDisk SDSSDH3 1T00", "ssd", 1000, "SanDisk Ultra 3D 1 TB"],
    ["Micron 2400 MTFDKBA1T0QFM", "nvme", 1000, "Micron 2400 1 TB"],
    ["Micron_2300_MTFDHBA512TDV", "nvme", 512, "Micron 2300 512 GB"],
    ["ADATA SX8200PNP", "nvme", 1024, "ADATA XPG SX8200 Pro 1 TB"],
    ["Force MP510", "nvme", 960, "Corsair Force MP510 960 GB"],
    ["Corsair MP600 PRO", "nvme", 2000, "Corsair MP600 PRO 2 TB"],
    ["Sabrent Rocket 4.0 1TB", "nvme", 1000, "Sabrent Rocket 4.0 1 TB"],
    ["Lexar SSD NM790 1TB", "nvme", 1000, "Lexar NM790 1 TB"],
    ["NVMe Samsung SSD 980 1TB", "nvme", 1000, "Samsung 980 1 TB"],
    ["WD Elements 25A2 USB Device", "hdd", 2000, "WD Elements 25A2 2 TB"],
    // Nothing reads these, so they stay as Windows gave them.
    ["Msft Virtual Disk", "unknown", 128, "Msft Virtual Disk"],
    ["ZX-9 Mystery Drive", "ssd", 256, "ZX-9 Mystery Drive"],
  ];
  it.each(table)("%s reads as its maker and product", (model, media, sizeGb, shown) => {
    expect(driveName({ model, media, sizeGb })).toBe(shown);
  });

  it("leaves the size out where a line says it itself", () => {
    expect(driveName({ model: "CT500MX500SSD1", media: "ssd", sizeGb: 500 }, { size: false })).toBe("Crucial MX500");
  });

  it("says the maker of a drive it knows only by maker, with the kind of drive", () => {
    expect(decodeDriveModel("TOSHIBA DT01ACA100")).toEqual({ maker: "Toshiba", sizeGb: 1000 });
    expect(decodeDriveModel("Msft Virtual Disk")).toBeUndefined();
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
    expect(names.sort()).toEqual(["NVMe SSD 960 GB Temperature", "Samsung 870 EVO 500 GB Temperature"]);
  });
});
