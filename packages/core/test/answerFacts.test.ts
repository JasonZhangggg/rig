import { describe, expect, it } from "vitest";
import { RECIPES, cpuLimit, findings, classifyEvent, type Inventory, type PCEvent, type RawEvent, type Snapshot } from "../src";
import { fixtures } from "../src/demo";

const NOW = Date.UTC(2026, 10, 20, 12, 0);
const MIN = 6e4, DAY = 864e5;
const atlas = (): Inventory => structuredClone(fixtures.atlas.inv);
const ev = (ago: number, source: string, id: number, message = "", level: RawEvent["level"] = "error"): PCEvent =>
  ({ t: NOW - ago, log: "System", source, id, level, message, kind: classifyEvent({ source, id }) });
const blueScreen = (ago: number, code = "0x00000124") => [
  ev(ago, "Microsoft-Windows-WER-SystemErrorReporting", 1001, `The computer has rebooted from a bugcheck. The bugcheck was: ${code} (0x0, 0x0).`),
  ev(ago + 30_000, "Microsoft-Windows-Kernel-Power", 41, "", "critical"),
];
const backdrop = [ev(28 * DAY, "Service Control Manager", 7000, "A service failed to start.")];
const run = (events: PCEvent[], inv = atlas(), snap: Snapshot | null = null) => findings({ inv, snap, facts: null, now: NOW, events: [...events, ...backdrop] });

describe("facts the chat and Home cards give", () => {
  it("knows the limits AMD publishes for its laptop processors", () => {
    expect(cpuLimit("AMD Ryzen 7 5800H with Radeon Graphics")).toBe(105);
    expect(cpuLimit("AMD Ryzen 9 4900HS with Radeon Graphics")).toBe(105);
    expect(cpuLimit("AMD Ryzen 7 7840HS w/ Radeon 780M Graphics")).toBe(100);
    expect(cpuLimit("AMD Ryzen 9 7945HX with Radeon Graphics")).toBe(100);
    expect(cpuLimit("AMD Ryzen AI 9 HX 370 w/ Radeon 890M")).toBe(100);
    // Still 95°C: the 6000 series, its 7035 refresh, and desktop chips.
    expect(cpuLimit("AMD Ryzen 7 6800H with Radeon Graphics")).toBe(95);
    expect(cpuLimit("AMD Ryzen 7 7735HS with Radeon Graphics")).toBe(95);
    expect(cpuLimit("AMD Ryzen 9 7950X 16-Core Processor")).toBe(95);
  });

  it("doesn't blame memory speed on a laptop whose memory is soldered at its maker's speed", () => {
    const inv = atlas();
    inv.machine.kind = "laptop";
    inv.memory.modules = [{ manufacturer: "Micron", capacityMb: 16384, speedMhz: 7467, smbiosType: 35, formFactor: 21 }, { manufacturer: "Micron", capacityMb: 16384, speedMhz: 7467, smbiosType: 35, formFactor: 21 }];
    const crash = run([...blueScreen(2 * DAY), ...blueScreen(5 * DAY)], inv).find((f) => f.id === "crashes")!;
    expect(crash.body).not.toMatch(/standard speed/);
  });

  it("says a crash came minutes after an install when it did", () => {
    const install = ev(2 * DAY + 20 * MIN, "Microsoft-Windows-WindowsUpdateClient", 19, "Installation Successful: Windows successfully installed the following update: NVIDIA - Display - 32.0.15.6094", "info");
    const resets = [2, 1, 0.5].map((d) => ev(d * DAY, "Display", 4101, "Display driver nvlddmkm stopped responding and has successfully recovered.", "warning"));
    const g = run([install, ...resets]).find((x) => x.id === "driver-resets")!;
    expect(g.body).toMatch(/started minutes after the NVIDIA graphics driver/);
  });

  it("gives one temperature for hard drives, in the card and its evidence", () => {
    const inv = atlas();
    inv.disks.push({ model: "WDC WD40EZAZ", sizeGb: 4000, media: "hdd" });
    const snap: Snapshot = { at: NOW, elevated: true, sensors: [{ id: "t", hw: "storage", hwName: "WDC WD40EZAZ", type: "temperature", name: "Temperature", value: 58, max: null }] };
    const card = run([], inv, snap).find((f) => f.id === "disk-hot-WDC WD40EZAZ")!;
    const said = [card.body, ...(card.evidence ?? [])].join(" ").match(/\d+°C(?! )|about \d+°C|around \d+°C/g)!.filter((t) => !t.startsWith("58"));
    expect(new Set(said.map((t) => t.replace(/\D/g, "")))).toEqual(new Set(["60"]));
  });

  it("doesn't promise hibernation frees as much space as there is memory", () => {
    const hib = RECIPES.find((r) => r.id === "hibernation")!;
    expect(JSON.stringify(hib)).not.toMatch(/as (big|much disk space) as (the|there is) memory/);
  });
});
