// The demo PCs' Windows, as the helper would read it. Versions match their inventories; dates and errors are made up.
import type { FactValue, UnitFacts } from "../../sheet/model";
import { demoUnit, type DemoPc, type Without } from "./fill";

const every: Record<string, FactValue> = {
  version: "24H2", build: "26100.2314", bits: "64-bit", channel: "Standard releases", bootMode: "UEFI", vm: "No", directx: "DirectX 12 (runtime 10.0.26100.2314)", opengl: "OpenGL 10.0.26100.2314, Vulkan loader 1.4.309.0",
  dotnet: [".NET Framework 4.8.09032", ".NET Desktop 8.0.11", ".NET 8.0.11"], clock: "The processor's own counter (TSC), 10 MHz", hpet: "The board has one", timer: "1 ms, 0.5 ms at best",
};
const calm: Without[] = [[{ why: "unsupported", say: "None to show" }, "wheaList"]];
const guarded = { vbs: "Running", hvci: "On", hypervisor: "Running" }, open = { vbs: "Off", hvci: "Off", hypervisor: "Not running" };

const units: Record<DemoPc, () => UnitFacts> = {
  atlas: () => demoUnit("windows", "windows", "Windows 11 Pro", { ...every, ...open, edition: "Windows 11 Pro", installed: "2024-10-12", uptime: "2026-11-16 18:22 (1 day 15 h 38 min)", computer: "Atlas", user: "demo", secureBoot: "On", credentialGuard: "Off", stackProtection: "Off", iommu: "On (AMD-Vi)", pageFile: "C:\\pagefile.sys, 4.8 GB, Windows picks the size", pageFileUse: "120 MB now, 1.1 GB at most", acpi: "6.5", whea: "None in the last 30 days" }, calm),
  pebble: () => demoUnit("windows", "windows", "Windows 11 Home", { ...every, ...guarded, edition: "Windows 11 Home", installed: "2025-02-03", uptime: "2026-11-12 08:05 (6 days 1 h 55 min)", computer: "Pebble", user: "demo", secureBoot: "On", credentialGuard: "Off", stackProtection: "On", iommu: "On (VT-d), and the BIOS asks for DMA protection", pageFile: "C:\\pagefile.sys, 8 GB, Windows picks the size", pageFileUse: "1.4 GB now, 3.2 GB at most", acpi: "6.5", whea: "None in the last 30 days" }, calm),
  comet: () => demoUnit("windows", "windows", "Windows 11 Home", { ...every, ...guarded, edition: "Windows 11 Home", installed: "2025-06-21", uptime: "2026-11-17 19:40 (14 h 20 min)", computer: "Comet", user: "demo", secureBoot: "On", credentialGuard: "Off", stackProtection: "On", iommu: "On (AMD-Vi)", pageFile: "C:\\pagefile.sys, 5.5 GB, Windows picks the size", pageFileUse: "300 MB now, 2 GB at most", acpi: "6.5", whea: "None in the last 30 days" }, calm),
  forge: () => demoUnit("windows", "windows", "Windows 11 Home", { ...every, ...open, edition: "Windows 11 Home", installed: "2024-12-28", uptime: "2026-11-15 10:11 (2 days 23 h 49 min)", computer: "Forge", user: "demo", secureBoot: "Off", credentialGuard: "Off", stackProtection: "Off", iommu: "Off in the BIOS, or this PC has none", pageFile: "C:\\pagefile.sys, 2.9 GB, Windows picks the size", pageFileUse: "200 MB now, 900 MB at most", acpi: "6.1", whea: "2 in the last 30 days", wheaList: { cols: ["When", "What", "Device"], rows: [["2026-11-09 21:14", "A PCI Express error, corrected", "Intel(R) PCIe Controller (x16) - 1901"], ["2026-10-30 19:02", "A PCI Express error, corrected", "Intel(R) PCIe Controller (x16) - 1901"]] } }),
};

export const windowsUnits = (pc: DemoPc): UnitFacts[] => [units[pc]()];
