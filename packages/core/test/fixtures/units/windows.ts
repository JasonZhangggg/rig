// Windows as the helper answers for it. Dates and names are invented.
import type { UnitFacts } from "../../../src";
import { demoUnit } from "../../../src/demo/units/fill";

export const windows11: UnitFacts = demoUnit("windows", "windows", "Windows 11 Home", {
  edition: "Windows 11 Home", version: "25H2", build: "26200.1742", bits: "64-bit", channel: "Standard releases", installed: "2026-01-10", uptime: "2026-12-22 09:14 (2 days 4 h 5 min)", bootMode: "UEFI", secureBoot: "On", vbs: "Running", hvci: "On", hypervisor: "Running", iommu: "On (VT-d)",
  directx: "DirectX 12 (runtime 10.0.26100.1742)", dotnet: [".NET Framework 4.8.09221", ".NET 8.0.22"], pageFile: "C:\\pagefile.sys, 2.4 GB, Windows picks the size", clock: "The processor's own counter (TSC), 10 MHz", whea: "None in the last 30 days", computer: "INVENTED-PC", user: "invented",
});
