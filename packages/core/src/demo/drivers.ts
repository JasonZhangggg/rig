// The demo PCs' drivers. Atlas, the tower: its RTX 4070 SUPER got NVIDIA's 565.90 two days before the first of its two
// graphics driver resets, and 560.94 and 556.12 are still in the driver store; its network and Bluetooth drivers each
// have one older version there too. Pebble: Intel graphics with one older version. Comet: its Radeon and its RTX 4060,
// nothing older. The versions and dates are the ones each PC's inventory gives (fixtures).
//
// The read is made as the helper would answer, then cleaned like the real one, with the demo's own driver changes
// (switched or removed here, and not undone) played over it. Each change Rig can make here gets a card made from the
// state it reads now, so the card's Now and After are always what the picture shows.

import type { Change } from "../client";
import { cleanDrivers, type DriverCleanupOp, type DriversRead, type DriverVersionOp } from "../drivers";
import type { Inventory } from "../telemetry";
import type { DemoNativeCard } from "./cards";
import { demoResets } from "./logs";

const DAY = 864e5;

interface RawPackage { inf: string; original: string; version: string; date: string; provider: string; class: string; bytes: number }
interface RawDevice { id: string; name: string; class: string; inf: string }
interface RawPC { devices: RawDevice[]; packages: RawPackage[]; history: (now: number) => { device: string; at: number; version: string; inf: string }[] }

export const DEMO_GPU_DEVICE = "PCI\\VEN_10DE&DEV_2783&SUBSYS_51741462&REV_A1\\4&2283F625&0&0019";
const GPU = DEMO_GPU_DEVICE;
const NIC = "PCI\\VEN_8086&DEV_125C&SUBSYS_7D751462&REV_04\\4&1A2B3C4D&0&00E4";
const BT = "USB\\VID_8087&PID_0033\\5&3C4D5E6F&0&14";
const AUDIO = "USB\\VID_0BDA&PID_4014&MI_00\\7&2B3C4D5E&0&0000";

/** When Atlas got 565.90: two days and a few hours before the first of its graphics driver resets. */
export const demoGpuChangedAt = (now: number) => demoResets(now)[1] - 2 * DAY - 3 * 3_600_000;

const atlas: RawPC = {
  devices: [
    { id: GPU, name: "NVIDIA GeForce RTX 4070 SUPER", class: "Display", inf: "oem45.inf" },
    { id: NIC, name: "Intel(R) Ethernet Controller I226-V", class: "Net", inf: "oem12.inf" },
    { id: BT, name: "Intel(R) Wireless Bluetooth(R)", class: "Bluetooth", inf: "oem27.inf" },
    { id: AUDIO, name: "Realtek USB Audio", class: "Media", inf: "oem22.inf" },
  ],
  packages: [
    { inf: "oem45.inf", original: "nv_dispi.inf", version: "32.0.15.6590", date: "2026-10-22", provider: "NVIDIA", class: "Display", bytes: 1_486_000_000 },
    { inf: "oem31.inf", original: "nv_dispi.inf", version: "32.0.15.6094", date: "2026-08-27", provider: "NVIDIA", class: "Display", bytes: 1_421_000_000 },
    { inf: "oem19.inf", original: "nv_dispi.inf", version: "32.0.15.5612", date: "2026-06-27", provider: "NVIDIA", class: "Display", bytes: 1_352_000_000 },
    { inf: "oem12.inf", original: "e2f.inf", version: "2.1.4.3", date: "2026-03-14", provider: "Intel", class: "Net", bytes: 2_400_000 },
    { inf: "oem8.inf", original: "e2f.inf", version: "1.1.4.43", date: "2025-07-01", provider: "Intel", class: "Net", bytes: 2_100_000 },
    { inf: "oem27.inf", original: "ibtusb.inf", version: "23.60.5.1", date: "2026-05-20", provider: "Intel Corporation", class: "Bluetooth", bytes: 18_300_000 },
    { inf: "oem26.inf", original: "ibtusb.inf", version: "23.40.0.2", date: "2025-12-02", provider: "Intel Corporation", class: "Bluetooth", bytes: 17_900_000 },
    { inf: "oem22.inf", original: "rtusba64.inf", version: "6.3.9600.2355", date: "2025-09-10", provider: "Realtek", class: "Media", bytes: 41_000_000 },
  ],
  history: (now) => {
    const t = demoGpuChangedAt(now);
    return [
      { device: GPU, at: t, version: "32.0.15.6590", inf: "oem45.inf" },
      { device: GPU, at: t - 58 * DAY, version: "32.0.15.6094", inf: "oem31.inf" },
      { device: GPU, at: t - 121 * DAY, version: "32.0.15.5612", inf: "oem19.inf" },
      { device: NIC, at: now - 140 * DAY, version: "2.1.4.3", inf: "oem12.inf" },
      { device: BT, at: now - 95 * DAY, version: "23.60.5.1", inf: "oem27.inf" },
    ];
  },
};

const IGPU = "PCI\\VEN_8086&DEV_7D55&SUBSYS_1F531043&REV_08\\3&11583659&0&10";
const pebble: RawPC = {
  devices: [{ id: IGPU, name: "Intel(R) Arc(TM) Graphics", class: "Display", inf: "oem33.inf" }],
  packages: [
    { inf: "oem33.inf", original: "iigd_dch.inf", version: "32.0.101.6078", date: "2026-09-18", provider: "Intel Corporation", class: "Display", bytes: 1_120_000_000 },
    { inf: "oem29.inf", original: "iigd_dch.inf", version: "32.0.101.5768", date: "2026-05-30", provider: "Intel Corporation", class: "Display", bytes: 1_080_000_000 },
  ],
  history: (now) => [{ device: IGPU, at: now - 70 * DAY, version: "32.0.101.6078", inf: "oem33.inf" }],
};

const RADEON = "PCI\\VEN_1002&DEV_15BF&SUBSYS_1F531043&REV_C4\\4&2D3E4F5A&0&0041";
const RTX4060 = "PCI\\VEN_10DE&DEV_28E0&SUBSYS_3AB31043&REV_A1\\4&1B2C3D4E&0&0008";
const comet: RawPC = {
  devices: [
    { id: RADEON, name: "AMD Radeon(TM) 780M Graphics", class: "Display", inf: "oem14.inf" },
    { id: RTX4060, name: "NVIDIA GeForce RTX 4060 Laptop GPU", class: "Display", inf: "oem17.inf" },
  ],
  packages: [
    { inf: "oem14.inf", original: "u0412345.inf", version: "32.0.21025.1024", date: "2026-08-14", provider: "Advanced Micro Devices, Inc.", class: "Display", bytes: 960_000_000 },
    { inf: "oem17.inf", original: "nvami.inf", version: "32.0.15.8142", date: "2026-10-02", provider: "NVIDIA", class: "Display", bytes: 1_390_000_000 },
  ],
  history: (now) => [
    { device: RADEON, at: now - 40 * DAY, version: "32.0.21025.1024", inf: "oem14.inf" },
    { device: RTX4060, at: now - 33 * DAY, version: "32.0.15.8142", inf: "oem17.inf" },
  ],
};

const pcOf = (inv: Inventory): RawPC => (inv.machine.kind !== "laptop" ? atlas : inv.machine.id === "demo-comet" ? comet : pebble);

/** The demo's driver ops still made, oldest first. */
function made(changes: readonly Change[]): { at: number; op: DriverVersionOp | DriverCleanupOp }[] {
  const out: { at: number; op: DriverVersionOp | DriverCleanupOp }[] = [];
  for (const c of [...changes].reverse()) {
    if (c.status !== "applied") continue;
    for (const a of c.applied) {
      if (a.step.kind === "native" && (a.step.op.name === "driverVersion" || a.step.op.name === "driverCleanup")) out.push({ at: Date.parse(c.at), op: a.step.op });
    }
  }
  return out;
}

/** A demo PC's drivers, as the helper would read them with this demo's own changes made. */
export function demoDrivers(inv: Inventory, changes: readonly Change[], now: number): DriversRead {
  const pc = pcOf(inv);
  // Forge, the other desktop, has Atlas's drivers on its own card.
  const card = inv.gpus.find((g) => !g.integrated)?.name;
  const devices = pc.devices.map((d) => ({ ...d, ...(pc === atlas && d.id === GPU && card ? { name: card } : {}) }));
  let packages = pc.packages.map((p) => ({ ...p }));
  const history = pc.history(now);
  for (const { at, op } of made(changes)) {
    if (op.name === "driverVersion") {
      const d = devices.find((x) => x.id === op.device), p = packages.find((x) => x.inf === op.inf);
      if (d && p) { d.inf = p.inf; history.push({ device: d.id, at, version: p.version, inf: p.inf }); }
    } else packages = packages.filter((p) => !op.infs.includes(p.inf));
  }
  const used = new Set(devices.map((d) => d.inf));
  return cleanDrivers({ at: now, devices, packages: packages.map((p) => ({ ...p, inUse: used.has(p.inf) })), history }, now);
}

/** The helper's line for a switch (Drivers.cs Preview): the package in use, and the one the op names. */
function switchLine(read: DriversRead, op: DriverVersionOp, current = read.devices.find((d) => d.device === op.device)?.current.inf): string {
  const d = read.devices.find((x) => x.device === op.device)!;
  const now = read.packages.find((p) => p.inf === current)!, to = read.packages.find((p) => p.inf === op.inf)!;
  return `${d.name}: driver ${now.version} (${now.date}, ${now.inf}, ${now.provider}); ${to.inf} is ${to.version} (${to.date}, ${to.provider})`;
}

/** The helper's line for a cleanup: each package it names, in the store or gone. */
function cleanupLine(read: DriversRead, op: DriverCleanupOp, gone = false): string {
  return op.infs.map((inf) => {
    const p = read.packages.find((x) => x.inf === inf);
    return !p || gone ? `${inf}: gone` : `${inf}: ${p.original} ${p.version}, ${p.bytes ?? 0} bytes`;
  }).join("; ");
}

let made_ = 0;

/** A card for a driver op on a demo PC, made from what it reads now, or null when the op names something it doesn't have. */
export function demoDriverCard(read: DriversRead, op: DriverVersionOp | DriverCleanupOp): DemoNativeCard | null {
  const n = ++made_;
  if (op.name === "driverVersion") {
    const d = read.devices.find((x) => x.device === op.device);
    if (!d || !read.packages.some((p) => p.inf === op.inf) || d.current.inf === op.inf) return null;
    return {
      key: `driver:${n}`, ask: "", asks: /(?!)/, says: "", title: "Switch a driver", op,
      read: switchLine(read, op), values: [], after: switchLine(read, op, op.inf),
    };
  }
  if (op.infs.some((inf) => !read.packages.some((p) => p.inf === inf && !p.inUse))) return null;
  return { key: `driver:${n}`, ask: "", asks: /(?!)/, says: "", title: "Remove old driver versions", op, read: cleanupLine(read, op), values: [], after: cleanupLine(read, op, true) };
}
