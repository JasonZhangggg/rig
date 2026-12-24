// Motherboards as the helper answers for them. Serial numbers, dates and what's plugged in are invented.
import type { UnitFacts } from "../../../src";
import { demoUnit } from "../../../src/demo/units/fill";

const SLOTS = ["Slot", "Kind", "Wired for", "In use", "What's in it", "Link now", "Link at most", "Address"];

/** Jason's: MSI's Z370-A PRO with an RTX 3070. */
export const z370: UnitFacts = demoUnit("motherboard", "board", "Micro-Star International Co., Ltd. Z370-A PRO (MS-7B48)", {
  maker: "Micro-Star International Co., Ltd.", model: "Z370-A PRO (MS-7B48)", version: "1.0", socket: "LGA1151", chipsetId: "8086:A2C9 rev 00", hostBridgeId: "8086:3E30 rev 0D", superIo: "Nuvoton NCT6797D",
  pcie: "PCIe 3.0 (8.0 GT/s)", usb: "USB 3, xHCI 1.0", biosVersion: "2.D0", biosDate: "2024-08-09", biosMaker: "American Megatrends Inc.", biosSize: 16, biosSegment: "F000", uefi: true, bootMode: "UEFI", secureBoot: "On", tpm: "Version 2.0", me: "11.8.93.4452 (Consumer SKU)",
  gpuLink: "x16 PCIe 1.0 (2.5 GT/s)", gpuLinkMax: "x16 PCIe 3.0 (8.0 GT/s)", memSlots: "4, 2 in use", memMax: 64, memEcc: "None", smbios: "3.1", serial: "INVENTED-0001", uuid: "00112233-4455-6677-8899-AABBCCDDEEFF",
  slots: { cols: SLOTS, rows: [["PCI_E1", "PCIe 3.0 x16", "x16", "Yes", "NVIDIA GeForce RTX 3070", "x16 PCIe 1.0 (2.5 GT/s)", "x16 PCIe 3.0 (8.0 GT/s)", "0:1:0"], ["PCI_E2", "PCIe 3.0 x1", "x1", "No", null, null, null, null]] },
  audio: ["Realtek ALC892"], lan: ["Intel(R) Ethernet Connection (2) I219-V"], pci: { cols: ["Address", "Name"], rows: [["0:0:0", "Host bridge"]] }, acpi: ["High precision event timer (PNP0103)"],
}, [[{ why: "unsupported", say: "Only on AMD boards" }, "agesa"]]);

/** An ASUS B550 board: AMD's ids only say its series, so its name says which chipset. */
export const b550: UnitFacts = demoUnit("motherboard", "board", "ASUSTeK COMPUTER INC. ROG STRIX B550-F GAMING", {
  maker: "ASUSTeK COMPUTER INC.", model: "ROG STRIX B550-F GAMING", chipsetId: "1022:43E9 rev 00", hostBridgeId: "1022:1480 rev 00", agesa: "ComboAm4v2PI 1.2.0.7",
}, [[{ why: "pawnio" }, "superIo ec"]]);
