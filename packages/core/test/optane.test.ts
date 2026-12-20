// Intel Optane Memory: whether the module is speeding up a drive, read from what Windows shows as Intel documents it,
// what that means for the PC, and the steps behind each option.
import { describe, expect, it } from "vitest";
import { buildPC, driveMaps, driveName, optaneBestOption, optaneFirmwareStep, optaneOf, optaneOptionHint, optaneQuestion, optaneSteps, type ChatEvent, type Disk, type Inventory, type StorageSetup, type Volume } from "../src";
import { DemoClient, fixtures } from "../src/demo";

/** DESKTOP-HMMU4KO as its helper reported it on Dec 20, 2026: an MX500 (D:), the Optane module with no volume, Windows on a Seagate NVMe (C:). */
const jason: Disk[] = [
  { model: "CT500MX500SSD1", media: "ssd", sizeGb: 500, number: 0, status: "healthy", healthPercent: 55 },
  { model: "INTEL MEMPEK1J016GAH", media: "nvme", sizeGb: 14, number: 1, status: "healthy", healthPercent: 100, pciVendor: "8086" },
  { model: "0X331111900329A0SEA000050000001T00025000", media: "nvme", sizeGb: 960, number: 2, status: "healthy", healthPercent: 100, pciVendor: "1bb1" },
];
const jasonVolumes: Volume[] = [{ letter: "C:", disk: 2, sizeGb: 893.2, freeGb: 720 }, { letter: "D:", label: "New Volume", disk: 0, sizeGb: 465.7, freeGb: 436.6 }];
const ahci: StorageSetup = { mode: "ahci", controller: "Standard SATA AHCI Controller", driver: "storahci", driverVersion: "10.0.26100.1", apps: [] };
const intel = { cpu: { name: "Intel(R) Core(TM) i7-8700K CPU @ 3.70GHz", cores: 6, threads: 12 }, board: { manufacturer: "Micro-Star International Co., Ltd.", product: "Z370-A PRO (MS-7B48)", biosVersion: "7B48v2D" } };

const read = (disks: Disk[], volumes: Volume[], storage: StorageSetup | null = ahci, over: Partial<Pick<Inventory, "cpu" | "board">> = {}) =>
  optaneOf({ disks, volumes, ...intel, ...over, ...(storage ? { storage } : {}) }, (d) => driveName(d));

describe("an Intel Optane Memory module", () => {
  it("reads as not in use when Windows shows it as a drive of its own, as on Jason's PC", () => {
    const o = read(jason, jasonVolumes)!;
    expect(o).toMatchObject({ module: "Intel Optane Memory M10 16 GB", disk: 1, sizeGb: 13, state: "off", mode: "ahci", intel: true });
    expect(o.driver).toEqual({ service: "storahci", version: "10.0.26100.1", intel: false });
    expect(o.accelerating).toBeUndefined();
    // Only the SATA SSD could be sped up; Windows is on an NVMe drive, which Optane can't speed up.
    expect(o.candidates).toEqual([{ name: "Crucial MX500 500 GB", media: "ssd", volumes: ["D:"], system: false }]);
    expect(o.windows).toMatchObject({ media: "nvme", canSpeedUp: false });
    expect(o.verdict.text).toMatch(/^Little to gain here\. It can't speed up .+, your Windows drive, since it's an NVMe SSD\. Crucial MX500 500 GB is an SSD already, and Optane was built to speed up hard drives\.$/);
    expect(o.options).toEqual(["extra", "setup"]);
  });

  it("reads as speeding up a drive when Windows lists the pair, and offers only turning it off", () => {
    const o = read([{ model: "Intel Optane+477GBSSD", media: "unknown", sizeGb: 512, number: 0 }], [{ letter: "C:", disk: 0, sizeGb: 476, freeGb: 200 }],
      { mode: "raid", controller: "Intel(R) Chipset SATA/PCIe RST Premium Controller", driver: "iaStorAC", driverVersion: "17.11.3.1010", apps: ["oms"] })!;
    expect(o).toMatchObject({ state: "on", accelerating: { name: "477 GB SSD with Intel Optane", volumes: ["C:"], hdd: false }, mode: "raid", apps: ["Intel Optane Memory and Storage Management"] });
    expect(o.driver).toEqual({ service: "iaStorAC", version: "17.11.3.1010", intel: true });
    expect(o.options).toEqual(["off"]);
    expect(o.verdict.text).toMatch(/speeding up an SSD, which gains little/);
    const hdd = read([{ model: "Intel Optane+931GBHDD", media: "unknown", sizeGb: 1000, number: 1 }], [], { mode: "raid", driver: "iaStorAC" })!;
    expect(hdd.verdict).toEqual({ tone: "ok", text: "It's doing what it was built for: making a hard drive feel quicker." });
  });

  it("leads with setting it up when there's a hard drive it could speed up", () => {
    const o = read([...jason, { model: "ST2000DM008-2FR102", media: "hdd", sizeGb: 2000, number: 3 }], jasonVolumes)!;
    expect(o.options).toEqual(["setup", "extra"]);
    expect(o.verdict.text).toMatch(/It could make Seagate BarraCuda 2 TB feel quicker, which is what Optane was built for/);
  });

  it("says Rig can't tell for a lone part of an H10, and that an AMD PC can't use one for speed", () => {
    expect(read([{ model: "INTEL HBRPEKNX0202AH", media: "nvme", sizeGb: 512, number: 0 }], [])).toMatchObject({ module: "Intel Optane Memory H10", state: "unknown", options: ["setup", "off"] });
    const amd = read(jason, jasonVolumes, { mode: "ahci", driver: "storahci" }, { cpu: { name: "AMD Ryzen 7 7800X3D", cores: 8, threads: 16 } })!;
    expect(amd.verdict.text).toBe("This PC can't use it for speed: Optane acceleration works only on Intel boards with Intel's RST driver.");
    expect(amd.options).toEqual(["extra"]);
  });

  it("is missing on a PC with no Optane module, and doesn't take an Optane SSD for one", () => {
    expect(read(fixtures.atlas.inv.disks, fixtures.atlas.inv.volumes)).toBeUndefined();
    expect(read([{ model: "INTEL SSDPED1D280GA", media: "nvme", sizeGb: 280, number: 0 }], [])).toBeUndefined();
  });

  it("says the mode, driver and apps aren't known when an older Rig sent no storage read", () => {
    const o = read(jason, jasonVolumes, null)!;
    expect(o).toMatchObject({ mode: "unknown", unread: true, apps: [] });
    expect(optaneSteps(o, "setup", { cpu: intel.cpu.name })[0]).toBe("Look at SATA Mode in the BIOS first. If it already says RAID, only the last two steps are needed.");
  });
});

describe("the steps behind each option", () => {
  const ctx = { cpu: intel.cpu.name, boardMaker: intel.board.manufacturer };

  it("sets acceleration up in Intel's documented order, warning that switching SATA mode needs Windows reinstalled", () => {
    const steps = optaneSteps(read(jason, jasonVolumes)!, "setup", ctx);
    expect(steps).toEqual([
      "Back up everything: Intel says switching SATA mode from AHCI to RAID stops an installed Windows from starting, so its way is a fresh Windows install.",
      "Make a Windows install USB and copy Intel's RST driver (17.11.3, Intel's driver for 8th and 9th gen) onto it.",
      "With the backup and USB ready, restart into the BIOS and set Settings > Advanced > Integrated Peripherals > SATA Mode to RAID (Intel RST Premium) and turn on M.2/Optane Genie. Your board manual's SATA Mode page shows it.",
      "Install Windows. When it can't see the drives, choose Load driver and pick the RST driver from the USB.",
      "Run Intel's RST setup (SetupRST.exe) in Windows. It also installs Intel Optane Memory and Storage Management from the Microsoft Store.",
      "In Intel Optane Memory and Storage Management, open Intel Optane Memory, choose Enable, pick Crucial MX500 500 GB (D:) and restart.",
    ]);
  });

  it("puts the restart into the BIOS at the BIOS step, after the backup and the install USB, and nowhere for the other options", () => {
    const o = read(jason, jasonVolumes)!;
    expect(optaneFirmwareStep(o, "setup", ctx)).toBe(3);
    expect(optaneFirmwareStep(read(jason, jasonVolumes, null)!, "setup", ctx)).toBe(4);
    expect(optaneFirmwareStep(o, "extra", ctx)).toBeUndefined();
    expect(optaneFirmwareStep(read(jason, jasonVolumes, { mode: "raid", driver: "iaStorAC", apps: ["oms"] })!, "setup", ctx)).toBeUndefined();
  });

  it("says what each option gets in a few words, and marks the one that fits an idle module best", () => {
    const o = read(jason, jasonVolumes)!;
    expect(o.options.map((k) => optaneOptionHint(o, k))).toEqual(["13 GB of fast space with its own letter.", "Speeds up D:. Needs a fresh Windows install."]);
    expect(optaneBestOption(o)).toBe("extra");
    const on = read([{ model: "Intel Optane+477GBSSD", media: "unknown", sizeGb: 512, number: 0 }], [], { mode: "raid", driver: "iaStorAC", apps: ["oms"] })!;
    expect(optaneBestOption(on)).toBeUndefined();
    expect(optaneOptionHint(on, "off")).toBe("Stops the cache. Back up first.");
  });

  it("skips the BIOS and the reinstall when the controller is already in RAID mode with Intel's driver", () => {
    const o = read(jason, jasonVolumes, { mode: "raid", driver: "iaStorAC", apps: ["oms"] })!;
    const steps = optaneSteps(o, "setup", ctx);
    expect(steps).toHaveLength(2);
    expect(steps.join(" ")).not.toMatch(/BIOS|reinstall|install USB/);
  });

  it("turns it off in Intel's app, and warns against switching back to AHCI", () => {
    const o = read([{ model: "Intel Optane+477GBSSD", media: "unknown", sizeGb: 512, number: 0 }], [], { mode: "raid", driver: "iaStorAC", apps: ["oms"] })!;
    const steps = optaneSteps(o, "off", ctx);
    expect(steps).toContain("Open Intel Optane Memory and Storage Management.");
    expect(steps).toContain("Go to the Intel Optane Memory tab and choose Disable, then confirm.");
    expect(steps).toContain("Leave SATA Mode on RAID in the BIOS: switching it to AHCI can stop Windows from starting.");
  });

  it("makes it a small drive in Disk Management, naming its disk number and size", () => {
    const steps = optaneSteps(read(jason, jasonVolumes)!, "extra", ctx);
    expect(steps[1]).toBe("Find Disk 1, about 13 GB, marked Unallocated. If Windows asks to initialize it, choose GPT.");
    expect(steps.some((s) => /formatting the wrong disk erases it/.test(s))).toBe(true);
    expect(steps.every((s) => s.length < 200)).toBe(true);
  });

  it("asks the chat a question naming the module and the PC", () => {
    expect(optaneQuestion(read(jason, jasonVolumes)!, "setup", "Forge")).toBe("How do I set up Intel Optane acceleration on Forge? Show me the steps for my Intel Optane Memory M10 16 GB.");
  });
});

describe("the storage map and the PC view", () => {
  it("names the module and the pair in plain words and marks their rows", () => {
    const maps = driveMaps({ disks: jason, volumes: jasonVolumes }, null);
    expect(maps.find((m) => m.optane)).toMatchObject({ model: "Intel Optane Memory M10 16 GB", optane: "module", volumes: [] });
    const [pair] = driveMaps({ disks: [{ model: "Intel Optane+477GBSSD", media: "unknown", sizeGb: 512, number: 0 }], volumes: [{ letter: "C:", disk: 0, sizeGb: 476, freeGb: 200 }] }, null);
    expect(pair).toMatchObject({ model: "477 GB SSD with Intel Optane", optane: "paired" });
  });

  it("puts the Optane read on the PC, and leaves it off a PC without one", () => {
    expect(buildPC(fixtures.forge.inv, null, null).optane).toMatchObject({ module: "Intel Optane Memory M10 16 GB", state: "off", mode: "ahci" });
    expect(buildPC(fixtures.atlas.inv, null, null).optane).toBeUndefined();
  });

  it("answers an option's question in the demo with its steps, and a restart into the BIOS for setting it up", async () => {
    DemoClient.pace = 0;
    const demo = new DemoClient({ optane: true });
    const events: ChatEvent[] = [];
    await demo.chat("demo-forge", [{ id: "q", from: "you", text: "How do I set up Intel Optane acceleration on Forge? Show me the steps." }], (e) => events.push(e));
    const steps = events.find((e) => e.type === "steps");
    expect(steps).toMatchObject({ type: "steps", firmwareSetup: true, firmwareStep: 3 });
    expect(steps && "steps" in steps && steps.steps[0]).toMatch(/^Back up everything/);
    // The words above the steps don't repeat step 1's warning.
    const said = events.flatMap((e) => (e.type === "text" ? [e.text] : [])).join("");
    expect(said).toBe("Acceleration needs the board's SATA controller in RAID mode, and it's in AHCI now. Little to gain here. It can't speed up Seagate FireCuda 520 1 TB, your Windows drive, since it's an NVMe SSD. Crucial MX500 500 GB is an SSD already, and Optane was built to speed up hard drives.");
    expect((await demo.machines()).map((p) => p.name)).toContain("Forge");
    expect((await new DemoClient().machines()).map((p) => p.name)).not.toContain("Forge");
  });
});
