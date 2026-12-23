// Drivers: which driver each device uses, the older versions still in Windows' driver store, a driver that changed just
// before new crashes, and the two native ops that switch a driver or remove old versions, with honest tiers.

import { describe, expect, it } from "vitest";
import {
  canonicalNative, changedBeforeCrashes, checkStep, cleanDrivers, cleanEvents, cleanupCount, compareVersions, deviceDriverRows, crashLinkWords, driverTimeline, installedAt, makerVersion,
  nativeRows, oldVersions, packageWords, parseCleanupLine, parseSwitchLine, rollbackTarget, switchable, unswitchableWhy, type DeviceDriver, type Step,
} from "../src";
import { DemoClient } from "../src/demo";
import { demoGpuChangedAt } from "../src/demo/drivers";
import { demoEvents } from "../src/demo/logs";

const DAY = 864e5;
const NOW = Date.parse("2026-12-20T12:00:00Z");
const pkg = (inf: string, version: string, date: string, extra: Record<string, unknown> = {}) => ({ inf, original: "nv_dispi.inf", version, date, provider: "NVIDIA", class: "Display", bytes: 1_400_000_000, ...extra });
const GPU = "PCI\\VEN_10DE&DEV_2783\\4&1";

function read(history: { at: number; version: string; inf?: string }[] = []) {
  return cleanDrivers({
    at: NOW,
    devices: [{ id: GPU, name: "NVIDIA GeForce RTX 4070 SUPER", class: "Display", inf: "oem45.inf" }],
    packages: [pkg("oem45.inf", "32.0.15.6590", "2026-10-22", { inUse: true }), pkg("oem19.inf", "32.0.15.5612", "2026-06-27"), pkg("oem31.inf", "32.0.15.6094", "2026-08-27")],
    history: history.map((h) => ({ device: GPU, ...h })),
  }, NOW);
}

describe("the drivers read", () => {
  it("gives each device the package it uses and every other version of the same driver, newest first", () => {
    const r = read();
    expect(r.devices).toHaveLength(1);
    const d = r.devices[0];
    expect(d.current.inf).toBe("oem45.inf");
    expect(d.others.map((p) => p.version)).toEqual(["32.0.15.6094", "32.0.15.5612"]);
    expect(rollbackTarget(d)?.inf).toBe("oem31.inf");
  });

  it("finds the older driver Windows Update put in under another file name, and counts its size", () => {
    // An RTX 3070 with 621.47 from NVIDIA's installer over 610.88 from Windows Update, as the helper reads it.
    const r = cleanDrivers({
      at: NOW,
      devices: [{ id: GPU, name: "NVIDIA GeForce RTX 3070", class: "Display", inf: "oem45.inf" }, { id: "USB\\1", name: "Bluetooth", class: "Bluetooth", inf: "oem7.inf" }],
      packages: [
        pkg("oem45.inf", "32.0.16.2147", "2026-11-28", { inUse: true }), pkg("oem31.inf", "32.0.16.1088", "2026-07-14", { original: "nv_dispig.inf", bytes: 2_700_000_000, fits: ["oem45.inf"] }),
        pkg("oem7.inf", "2.0", "2026-01-01", { original: "bt.inf", class: "Bluetooth", provider: "Intel", inUse: true }), pkg("oem6.inf", "1.0", "2025-01-01", { original: "bt.inf", class: "Bluetooth", provider: "Intel", bytes: 38_000_000 }),
        // Another card's driver: Windows doesn't take it for this one, so it's no older version of its driver.
        pkg("oem9.inf", "31.0.15.3623", "2023-01-01", { original: "nv_other.inf" }),
      ],
    }, NOW);
    expect(rollbackTarget(r.devices[0])?.inf).toBe("oem31.inf");
    expect(oldVersions(r).map((o) => [o.pkg.inf, o.of])).toEqual([["oem31.inf", "NVIDIA GeForce RTX 3070"], ["oem6.inf", "Bluetooth"]]);
    expect(oldVersions(r).reduce((n, o) => n + o.pkg.bytes!, 0)).toBe(2_738_000_000);
  });

  it("is read as outside data: a package that isn't a store name, a version that isn't one and a device with no package are dropped", () => {
    const r = cleanDrivers({
      devices: [{ id: GPU, name: "GPU", inf: "C:\\evil.inf" }, { id: "X\\1", name: "", inf: "oem1.inf" }],
      packages: [pkg("../oem1.inf", "1.0", "2026-01-01"), pkg("oem2.inf", "latest", "2026-01-01"), pkg("oem3.inf", "1.2.3", "not a date", { provider: "A\nB" })],
      history: [{ device: GPU, at: "yesterday", version: "1.0" }],
    }, NOW);
    expect(r.devices).toEqual([]);
    expect(r.packages.map((p) => [p.inf, p.date, p.provider])).toEqual([["oem3.inf", "", "A B"]]);
  });

  it("keeps one change per version, when it first went in", () => {
    const d = read([{ at: NOW - 2 * DAY, version: "32.0.15.6590" }, { at: NOW - 9 * DAY, version: "32.0.15.6590" }, { at: NOW - 70 * DAY, version: "32.0.15.6094" }]).devices[0];
    expect(d.history.map((h) => h.at)).toEqual([NOW - 9 * DAY, NOW - 70 * DAY]);
    expect(installedAt(d)).toBe(NOW - 9 * DAY);
  });

  it("draws each version on a line, oldest first, with when it went in", () => {
    const d = read([{ at: NOW - 9 * DAY, version: "32.0.15.6590", inf: "oem45.inf" }, { at: NOW - 70 * DAY, version: "32.0.15.6094", inf: "oem31.inf" }]).devices[0];
    const line = driverTimeline(d);
    expect(line.map((m) => [packageWords(m.pkg), m.current, m.older, m.installedAt])).toEqual([
      ["556.12 (Jun 27, 2026)", false, true, undefined],
      ["560.94 (Aug 27, 2026)", false, true, NOW - 70 * DAY],
      ["565.90 (Oct 22, 2026)", true, false, NOW - 9 * DAY],
    ]);
  });

  it("names NVIDIA's own version and leaves every other maker's as Windows has it", () => {
    expect(makerVersion({ version: "32.0.15.6590", provider: "NVIDIA" })).toBe("565.90");
    expect(makerVersion({ version: "31.0.15.3623", provider: "NVIDIA" })).toBe("536.23");
    expect(makerVersion({ version: "2.1.4.3", provider: "Intel" })).toBeNull();
    expect(compareVersions("32.0.15.6094", "32.0.15.6590")).toBeLessThan(0);
    expect(compareVersions("10.1", "9.9.9")).toBeGreaterThan(0);
  });

  it("switches only a driver one device uses, never one Windows needs to start or one that updates firmware", () => {
    const base = read().devices[0];
    expect(switchable(base)).toBe(true);
    expect(unswitchableWhy({ ...base, shared: 12 })).toMatch(/^12 devices share this driver/);
    expect(unswitchableWhy({ ...base, class: "SCSIAdapter" })).toMatch(/Windows needs this driver to start/);
    expect(unswitchableWhy({ ...base, class: "Firmware" })).toMatch(/firmware/);
  });
});

describe("the drivers people look for", () => {
  // The MSI Z370-A PRO with Realtek's sound driver from April and Windows' own network one, as the helper reads it.
  it("lists sound, network, Wi-Fi and one line for the chipset, and leaves out a graphics card's HDMI sound and virtual ones", () => {
    const p = (inf: string, cls: string, provider: string, version: string, date: string) => ({ inf, original: `${inf.slice(0, -4)}x.inf`, version, date, provider, class: cls, inUse: true });
    const r = cleanDrivers({
      devices: [
        { id: "HDAUDIO\\FUNC_01&VEN_10EC&DEV_0892\\4&1", name: "Realtek(R) Audio", class: "MEDIA", inf: "oem4.inf", installed: Date.parse("2026-04-24T18:00:00Z") },
        { id: "HDAUDIO\\FUNC_01&VEN_10DE&DEV_009D\\5&1", name: "NVIDIA High Definition Audio", class: "MEDIA", inf: "oem5.inf" },
        { id: "PCI\\VEN_8086&DEV_2723\\6&1", name: "Intel(R) Wi-Fi 6 AX200 160MHz", class: "Net", inf: "oem6.inf" },
        { id: "PCI\\VEN_8086&DEV_A2A0\\3&1", name: "Intel(R) 200 Series Chipset Family SMBus", class: "System", inf: "oem7.inf" },
        { id: "PCI\\VEN_8086&DEV_A2BA\\3&2", name: "Intel(R) Management Engine Interface", class: "System", inf: "oem8.inf" },
        { id: "ROOT\\NET\\0000", name: "TAP-Windows Adapter V9", class: "Net", inf: "oem9.inf" },
      ],
      packages: [p("oem4.inf", "MEDIA", "Realtek Semiconductor Corp.", "6.0.9549.1", "2023-08-01"), p("oem5.inf", "MEDIA", "NVIDIA", "1.4.4.6", "2026-09-01"), p("oem6.inf", "Net", "Intel", "23.60.1.2", "2026-05-20"),
        p("oem7.inf", "System", "INTEL", "10.1.1.45", "1968-07-18"), p("oem8.inf", "System", "Intel", "2406.5.5.0", "2024-02-01"), p("oem9.inf", "Net", "TAP-Windows Provider V9", "9.24", "2019-09-27")],
      windows: [{ id: "PCI\\VEN_8086&DEV_15B8\\3&3", name: "Intel(R) Ethernet Connection (2) I219-V", class: "Net" }],
    }, NOW);
    const pc = { kind: "tower", parts: { motherboard: { maker: "Micro-Star International Co., Ltd.", model: "Z370-A PRO (MS-7B48)" } } } as never;
    const rows = deviceDriverRows(r, pc, NOW);
    expect(rows.map((x) => [x.name, x.what, x.installed ?? null])).toEqual([
      ["Realtek Audio", "Sound driver", "6.0.9549.1"], ["Intel Wi-Fi 6 AX200 160MHz", "Wi-Fi driver", "23.60.1.2"],
      ["Intel Ethernet Connection (2) I219-V", "Network driver", null], ["Intel chipset", "Chipset driver", "2406.5.5.0"],
    ]);
    expect(rows[0].note).toBe("Released Aug 1, 2023, installed Apr 24");
    expect(rows[2].note).toMatch(/^Windows' own/);
    expect(rows.every((x) => x.link?.label === "MSI support")).toBe(true);
    // With only the driver Intel dates 1968, there's no release date to show.
    const old = deviceDriverRows({ ...r, devices: r.devices.filter((d) => /SMBus/.test(d.name)), windows: [] }, pc, NOW);
    expect(old.map((x) => [x.name, x.installed, x.note])).toEqual([["Intel chipset", "10.1.1.45", ""]]);
  });
});

describe("old versions to remove", () => {
  it("are packages no device uses that are older than one a device uses, with the roll back one marked to keep", () => {
    const r = read();
    expect(oldVersions(r).map((o) => [o.pkg.inf, o.newest, o.of])).toEqual([["oem31.inf", true, "NVIDIA GeForce RTX 4070 SUPER"], ["oem19.inf", false, "NVIDIA GeForce RTX 4070 SUPER"]]);
  });

  it("never include a newer version than the one in use, or a driver no device uses at all", () => {
    const r = cleanDrivers({
      devices: [{ id: GPU, name: "GPU", class: "Display", inf: "oem31.inf" }],
      packages: [pkg("oem31.inf", "32.0.15.6094", "2026-08-27", { inUse: true }), pkg("oem45.inf", "32.0.15.6590", "2026-10-22"), pkg("oem50.inf", "1.0.0.0", "2020-01-01", { original: "printer.inf", class: "Printer" })],
    }, NOW);
    expect(oldVersions(r)).toEqual([]);
  });
});

describe("a driver that changed before new crashes", () => {
  const reset = (t: number) => ({ t, log: "System", source: "Display", id: 4101, level: "warning", message: "Display driver nvlddmkm stopped responding and has successfully recovered." });
  const old = { t: NOW - 25 * DAY, log: "System", source: "Service Control Manager", id: 7036, level: "info", message: "A service started." };
  const changed = NOW - 9 * DAY;
  const d = read([{ at: changed, version: "32.0.15.6590", inf: "oem45.inf" }]).devices[0];

  it("is linked when graphics resets started within days of it and the week before had none", () => {
    const events = cleanEvents([old, reset(changed + 2 * DAY), reset(NOW - DAY)]);
    const link = changedBeforeCrashes(d, events, NOW)!;
    expect(link).toMatchObject({ at: changed, crashes: 2, first: changed + 2 * DAY, kinds: ["driverReset"] });
    const words = crashLinkWords(d, link, NOW);
    expect(words.title).toBe("Driver changed 9 days ago, then new graphics resets");
    expect(words.line).toBe("Graphics driver resets started 2 days after 565.90 went in. 2 since. Going back to the version before is a quick test.");
  });

  it("isn't linked when the crashes were already happening, came too late, or the log is too short to tell", () => {
    expect(changedBeforeCrashes(d, cleanEvents([old, reset(changed - 3 * DAY), reset(changed + DAY)]), NOW)).toBeNull();
    expect(changedBeforeCrashes(d, cleanEvents([old, reset(changed + 5 * DAY)]), NOW)).toBeNull();
    expect(changedBeforeCrashes(d, cleanEvents([reset(changed + DAY)]), NOW)).toBeNull();
  });

  it("counts a graphics reset only for a graphics driver", () => {
    const nic: DeviceDriver = { ...d, class: "Net" };
    expect(changedBeforeCrashes(nic, cleanEvents([old, reset(changed + DAY)]), NOW)).toBeNull();
  });
});

describe("switching a driver and removing old versions", () => {
  const sw = (op: Record<string, unknown>) => ({ kind: "native", op: { name: "driverVersion", ...op } }) as Step;
  const clean = (op: Record<string, unknown>) => ({ kind: "native", op: { name: "driverCleanup", ...op } }) as Step;

  it("keep only the device and the store package, and refuse a path or anything that isn't a published name", () => {
    expect(canonicalNative({ name: "driverVersion", device: GPU, inf: "OEM31.INF", force: true })).toEqual({ name: "driverVersion", device: GPU, inf: "oem31.inf" });
    for (const inf of ["C:\\Drivers\\nv.inf", "nv_dispi.inf", "oem31.inf /force", "", null]) expect(canonicalNative({ name: "driverVersion", device: GPU, inf })).toMatch(/^inf must be/);
    for (const device of ["", "a b", "PCI\\VEN;rm", null]) expect(canonicalNative({ name: "driverVersion", device, inf: "oem31.inf" })).toMatch(/^device must be/);
    expect(canonicalNative({ name: "driverCleanup", infs: ["oem31.inf", "OEM19.inf", "oem19.inf"], keep: true })).toEqual({ name: "driverCleanup", infs: ["oem19.inf", "oem31.inf"], keep: true });
    expect(canonicalNative({ name: "driverCleanup", infs: [], keep: true })).toMatch(/^infs must list/);
    expect(canonicalNative({ name: "driverCleanup", infs: ["*.inf"], keep: true })).toMatch(/^infs must list/);
    expect(canonicalNative({ name: "driverCleanup", infs: ["oem19.inf"] })).toMatch(/^keep must say/);
  });

  it("are honest about risk: a switch has its undo, a removal keeps a copy for undo or says it can't be undone", () => {
    expect(checkStep(sw({ device: GPU, inf: "oem31.inf" }))).toMatchObject({ status: "allowed", tier: 2, admin: true });
    const kept = checkStep(clean({ infs: ["oem19.inf"], keep: true }));
    expect(kept).toMatchObject({ status: "allowed", tier: 2, admin: true });
    expect(kept.status === "allowed" && kept.reasons.join(" ")).toMatch(/keeps a copy of each in its own folder first, so Undo can add them back/);
    const gone = checkStep(clean({ infs: ["oem19.inf"], keep: false }));
    expect(gone).toMatchObject({ status: "allowed", tier: 3 });
    expect(gone.status === "allowed" && gone.reasons.join(" ")).toMatch(/can't come back unless you download them again/);
  });

  it("show the version now and after from the helper's read", () => {
    const before = "NVIDIA GeForce RTX 4070 SUPER: driver 32.0.15.6590 (2026-10-22, oem45.inf, NVIDIA); oem31.inf is 32.0.15.6094 (2026-08-27, NVIDIA)";
    const after = "NVIDIA GeForce RTX 4070 SUPER: driver 32.0.15.6094 (2026-08-27, oem31.inf, NVIDIA); oem31.inf is 32.0.15.6094 (2026-08-27, NVIDIA)";
    expect(parseSwitchLine(before)?.device).toBe("NVIDIA GeForce RTX 4070 SUPER");
    const op = { name: "driverVersion" as const, device: GPU, inf: "oem31.inf" };
    const rows = [["Driver", "565.90", "560.94"], ["Driver date", "Oct 22, 2026", "Aug 27, 2026"]];
    expect(nativeRows(op, before)).toEqual(rows);
    expect(nativeRows(op, before, after)).toEqual(rows);
    expect(nativeRows(op)).toEqual([["Driver", "As it is now", "oem31.inf"]]);
    const line = "oem19.inf: nv_dispi.inf 32.0.15.5612, 1352000000 bytes; oem8.inf: e2f.inf 1.1.4.43, 2100000 bytes";
    expect(parseCleanupLine(line)).toHaveLength(2);
    expect(cleanupCount(line)).toBe("2 in the store, 1.4 GB");
    expect(cleanupCount("oem19.inf: gone; oem8.inf: gone")).toBe("None left");
  });
});

describe("the demo", () => {
  it("Atlas's graphics card has two older versions, and its driver changed two days before the first graphics reset and blue screen", async () => {
    DemoClient.pace = 0;
    const c = new DemoClient();
    const r = await c.drivers!("demo-atlas");
    expect(r.kind).toBe("done");
    if (r.kind !== "done") return;
    const gpu = r.read.devices.find((d) => d.class === "Display")!;
    expect(gpu.others.map((p) => packageWords(p))).toEqual(["560.94 (Aug 27, 2026)", "556.12 (Jun 27, 2026)"]);
    const now = Date.now();
    const link = changedBeforeCrashes(gpu, cleanEvents(demoEvents("tower", now)), now);
    expect(link?.at).toBe(demoGpuChangedAt(now));
    // Its two graphics resets and the two blue screens after it.
    expect(link?.crashes).toBe(4);
    expect(link?.kinds).toEqual(expect.arrayContaining(["blueScreen", "driverReset"]));
    DemoClient.pace = 1;
  });

  it("a roll back moves the graphics card to 560.94, and its undo moves it forward again", async () => {
    DemoClient.pace = 0;
    const c = new DemoClient();
    const step = { kind: "native", op: { name: "driverVersion", device: "PCI\\VEN_10DE&DEV_2783&SUBSYS_51741462&REV_A1\\4&2283F625&0&0019", inf: "oem31.inf" } } as const;
    const preview = await c.previewStep!("demo-atlas", step);
    expect(preview.outcome).toBe("ready");
    if (preview.outcome !== "ready") return;
    expect(nativeRows(step.op, preview.read)).toEqual([["Driver", "565.90", "560.94"], ["Driver date", "Oct 22, 2026", "Aug 27, 2026"]]);
    const applied = await c.applyStep!("demo-atlas", preview.nonce, { title: "Rolled back", by: "you" });
    expect(applied.outcome).toBe("applied");
    const after = await c.drivers!("demo-atlas");
    const gpu = after.kind === "done" ? after.read.devices.find((d) => d.class === "Display")! : null;
    expect(gpu?.current.version).toBe("32.0.15.6094");
    if (applied.outcome === "applied") await c.undoStep!("demo-atlas", applied.undo.id);
    const back = await c.drivers!("demo-atlas");
    expect(back.kind === "done" && back.read.devices.find((d) => d.class === "Display")!.current.version).toBe("32.0.15.6590");
    DemoClient.pace = 1;
  });
});
