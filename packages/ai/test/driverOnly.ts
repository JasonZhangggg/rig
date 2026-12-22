// PCs whose graphics driver went in without its maker's app: straight from NVIDIA, AMD or Intel, or by Windows Update.
// Each read Ask can make that comes back empty there, with the answer the PC gives, so a test can hold what the model sees.
import { buildPC, type Inventory, type PcReadResult, type PcReadSpec, type SystemFacts } from "@rig/core";
import { SimulatedLink, fixtures } from "@rig/core/demo";
import { type ChatContext } from "../src/chat";

export type Gpu = Inventory["gpus"][number];
export const NVIDIA: Gpu = { name: "NVIDIA GeForce GTX 1080", vendor: "nvidia", vramMb: 8192, driverVersion: "566.36", driverDate: "Dec 3, 2026", integrated: false };
export const AMD: Gpu = { name: "AMD Radeon RX 6700 XT", vendor: "amd", vramMb: 12288, driverVersion: "32.0.21025.1024", driverDate: "Aug 14, 2026", integrated: false };
export const INTEL: Gpu = { name: "Intel(R) UHD Graphics 630", vendor: "intel", driverVersion: "31.0.101.2130", driverDate: "Oct 7, 2025", integrated: true };
/** How the helper sends a card Windows runs with its own basic driver, before the maker's is in. */
export const BASIC: Gpu = { name: "Microsoft Basic Display Adapter", vendor: "nvidia", basicDriver: true, integrated: false };
/** The same from a helper before it knew: Windows' own version, turned into a number that looks like NVIDIA's. */
export const BASIC_OLD: Gpu = { name: "Microsoft Basic Display Adapter", vendor: "nvidia", driverVersion: "126.10", driverDate: "Jun 21, 2006", integrated: false };

export async function pcWith(gpus: Gpu[], over: Partial<ChatContext> = {}, facts?: SystemFacts): Promise<ChatContext> {
  const link = new SimulatedLink({ ...fixtures.atlas.inv, gpus }, facts ?? fixtures.atlas.facts, { now: () => Date.now() });
  const [inventory, f, snap] = await Promise.all([link.inventory(), link.facts(), link.snapshot()]);
  const { findings: _f, ...view } = buildPC(inventory, snap, f);
  return { view, facts: f, inventory, live: true, commandSteps: true, recipeSteps: true, ...over };
}

type Reply = { ok: true; text: string } | { ok: false; error: string };
/** Reads that come back empty, short or as an error on a PC with only the driver. The gpu ones are the words of a helper from before 0.3.13. */
export const EMPTY: Record<"nvidia" | "amd" | "intel", [read: PcReadSpec, says: Reply][]> = {
  nvidia: [
    [{ kind: "registry", key: "HKLM\\SOFTWARE\\NVIDIA Corporation\\Global\\GFExperience" }, { ok: false, error: "That registry key isn't there." }],
    [{ kind: "registry", key: "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall" }, { ok: true, text: JSON.stringify({ key: "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall", values: {}, subkeys: ["7-Zip", "Steam", "{0A3F2C10}"] }) }],
    [{ kind: "cmdlet", command: "winget list --id Nvidia.GeForceExperience" }, { ok: true, text: "No installed package found matching input criteria." }],
    [{ kind: "cmdlet", command: "winget list" }, { ok: true, text: "Name   Id   Version\n-------------------\n7-Zip  7zip.7zip  24.08\nSteam  Valve.Steam  2.10" }],
    [{ kind: "cmdlet", command: "Get-AppxPackage -Name NVIDIACorp.NVIDIAControlPanel" }, { ok: true, text: "" }],
    [{ kind: "cim", class: "Win32_PnPSignedDriver", properties: ["DeviceName", "DriverVersion"], filter: [{ property: "DeviceName", value: "NVIDIA" }] }, { ok: true, text: "[]" }],
    [{ kind: "cim", class: "Win32_Service", properties: ["Name", "State"], filter: [{ property: "Name", value: "NvContainerLocalSystem" }] }, { ok: true, text: "[]" }],
    [{ kind: "cmdlet", command: "Get-WindowsDriver -Online" }, { ok: false, error: "The requested operation requires elevation." }],
    [{ kind: "gpu", vendor: "nvidia" }, { ok: false, error: "NVIDIA's graphics driver isn't on this PC, so there are no NVIDIA settings to read or change." }],
    [{ kind: "screen", app: "NVIDIA Control Panel", goal: ["Manage 3D settings"] }, { ok: false, error: "NVIDIA Control Panel isn't on this PC, or isn't where Rig looks for it." }],
    [{ kind: "log", source: "vendor", vendor: "nvidia" } as PcReadSpec, { ok: true, text: JSON.stringify({ vendor: "NVIDIA", folders: [], files: [] }) }],
  ],
  amd: [
    [{ kind: "registry", key: "HKLM\\SOFTWARE\\AMD\\CN" }, { ok: false, error: "That registry key isn't there." }],
    [{ kind: "cmdlet", command: "winget list --name \"AMD Software\"" }, { ok: true, text: "No installed package found matching input criteria." }],
    [{ kind: "gpu", vendor: "amd" }, { ok: false, error: "AMD's graphics driver isn't on this PC, so there are no AMD settings to read or change." }],
  ],
  intel: [
    [{ kind: "cmdlet", command: "winget list --name \"Intel Driver & Support Assistant\"" }, { ok: true, text: "No installed package found matching input criteria." }],
    [{ kind: "gpu", vendor: "intel" }, { ok: false, error: "Intel's graphics driver isn't on this PC, so there are no Intel settings to read or change." }],
  ],
};

export const answered = (says: Reply) => (id: string): PcReadResult => ({ id, ...says });
