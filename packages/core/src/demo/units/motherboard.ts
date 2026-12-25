// The demo PCs' motherboards, as the helper would read them. Chips, slots and ids are the real models'; serial numbers,
// firmware versions and what's plugged into USB are made up.
import type { FactTable, FactValue, UnitFacts } from "../../sheet/model";
import { demoUnit, type DemoPc, type Without } from "./fill";

const table = (cols: string, ...rows: FactTable["rows"]): FactTable => ({ cols: cols.split("|"), rows });
const SLOTS = "Slot|Kind|Wired for|In use|What's in it|Link now|Link at most|Slot at most|Lanes from|Address";
const DIRECT = "What it is|Kind|Link now|Link at most|Slot at most|Lanes from|Address";
const PORTS = "Hub|Port|Kind|Plugged in|USB|Runs at|Can do|Asks for|Maker|Ids|Driver";
const PCI = "Address|Kind|Name|Ids|Link now|Link at most|Port|Payload|Uses|Maker|Driver|Driver date";
const ONBOARD = "Name|Kind|On|Device";
const MS = "Microsoft 10.0.26100.1";
const link = (lanes: number, gen: number) => `x${lanes} PCIe ${gen === 1 ? "1.1" : `${gen}.0`} (${["", "2.5", "5.0", "8.0", "16.0", "32.0"][gen]} GT/s)`;
/** A slot with nothing in it, as a board that gives its slots no place lists it. */
const free = (name: string, kind: string, wired: string, from: string | null = null, most: string | null = null): FactTable["rows"][number] => [name, kind, wired, "No", null, null, null, most, from, null];
const empty = (hub: number, port: number, kind = "USB 3"): FactTable["rows"][number] => [hub, port, kind, null, null, null, null, null, null, null, null];

const every: Record<string, FactValue> = { uefi: true, bootMode: "UEFI", biosSegment: "F000", memEcc: "None" };
const common: Without[] = [
  [{ why: "unsupported", say: "The board doesn't say" }, "sku family systemSerial"],
  [{ why: "unsupported", say: "The board lists none" }, "connectors"],
  [{ why: "unsupported", say: "None" }, "serialPorts"],
  [{ why: "unsupported", say: "None that Rig can read on this board" }, "ec"],
];
const laptop: Without[] = [...common, [{ why: "unsupported", say: "None that Rig knows on this board. Laptops use a chip of their own" }, "superIo"], [{ why: "unsupported", say: "No network chip on PCI Express" }, "lan"]];
const noDmi: Without = [{ why: "unsupported", say: "Windows doesn't show Intel's (DMI)" }, "chipsetLink"];
const noMe: Without = [{ why: "unsupported", say: "Only on Intel boards" }, "me"], noAgesa: Without = [{ why: "unsupported", say: "Only on AMD boards" }, "agesa"], quiet: Without = [{ why: "unsupported", say: "This board doesn't pass it on. The BIOS page on the maker's site often names it" }, "agesa"];

const units: Record<DemoPc, () => UnitFacts> = {
  atlas: () => demoUnit("motherboard", "board", "Micro-Star International Co., Ltd. MAG B650 TOMAHAWK WIFI (MS-7D75)", {
    ...every, maker: "Micro-Star International Co., Ltd.", model: "MAG B650 TOMAHAWK WIFI (MS-7D75)", version: "1.0", socket: "AM5", chipsetId: "1022:43F4 rev 01", hostBridgeId: "1022:14D8 rev 00", superIo: "Nuvoton NCT6687D", pcie: "PCIe 4.0 (16.0 GT/s)", usb: "USB 3, xHCI 1.20",
    biosVersion: "7D75v1H", biosDate: "2026-03-12", biosMaker: "American Megatrends International, LLC.", biosSize: 32, secureBoot: "On", tpm: "Version 2.0", tpmMaker: "AMD (in the processor), firmware 6.32.0.6", microcode: "0xA60120C",
    gpuLink: link(16, 1), gpuLinkMax: link(16, 4), memSlots: "4, 2 in use", memMax: 192,
    chipsetLink: link(4, 4),
    slots: table(SLOTS, ["PCI_E1", "PCIe 4.0 x16", "x16", "Yes", "NVIDIA GeForce RTX 4070 SUPER", link(16, 1), link(16, 4), link(16, 4), "Processor", "1:0:0"], free("PCI_E2", "PCIe 4.0 x16", "x4", "Chipset", link(4, 4)), free("PCI_E3", "PCIe 3.0 x1", "x1", "Chipset", link(1, 3)), ["M2_1", "M.2 Socket 3", "x4", "Yes", "Samsung NVMe Controller", link(2, 4), link(4, 4), link(4, 4), "Processor", "2:0:0"], free("M2_2", "M.2 Socket 3", "x4", "Processor", link(4, 4)), free("M2_3", "M.2 Socket 3", "x4", "Chipset", link(4, 4))),
    direct: table(DIRECT, ["Realtek Gaming 2.5GbE Family Controller", "Ethernet", link(1, 2), link(1, 2), link(1, 4), "Chipset", "8:0:0"], ["AMD RZ616 Wi-Fi 6E 160MHz", "Network", link(1, 2), link(1, 2), link(1, 4), "Chipset", "9:0:0"], ["Standard SATA AHCI Controller", "SATA", null, null, null, "Chipset", "12:0:0"]),
    audio: ["Realtek ALC897"], lan: ["Realtek Gaming 2.5GbE Family Controller"], wifi: ["AMD RZ616 Wi-Fi 6E 160MHz"], storage: ["Standard NVM Express Controller (NVMe)", "Standard SATA AHCI Controller"], usbControllers: ["AMD USB 3.10 eXtensible Host Controller - 1.20 (Microsoft)", "AMD USB 3.10 eXtensible Host Controller - 1.10 (Microsoft)"],
    usbPorts: table(PORTS, [1, 1, "USB 3", "G502 HERO Gaming Mouse", "2.0", "12 Mbit/s", "12 Mbit/s", "300 mA", "Logitech", "046D:C08B", MS], [1, 2, "USB 3", "Wooting 60HE", "2.0", "480 Mbit/s", "480 Mbit/s", "500 mA", "Wooting", "31E3:1312", MS], empty(1, 3), [1, 4, "Type-C, USB 3", null, null, null, null, null, null, null, null], [2, 1, "USB 2, inside", "Mystic Light", "1.1", "12 Mbit/s", "12 Mbit/s", "100 mA", "MSI", "0DB0:0076", MS], empty(2, 2)),
    system: "Micro-Star International Co., Ltd. MS-7D75", case: "Desktop", smbios: "3.6", onboard: table(ONBOARD, ["Realtek 2.5GbE LAN", "Ethernet", "Yes", "Realtek Gaming 2.5GbE Family Controller"], ["Realtek Audio", "Sound", "Yes", null]), serial: "DEMO-07D7516-0001", uuid: "0D3E0A71-0000-4000-8000-00000000A71A",
    pci: table(PCI, ["0:0:0", "Host bridge", "PCI standard host CPU bridge", "1022:14D8 rev 00", null, null, "Built into the processor or chipset", null, null, "(Standard system devices)", MS, "2006-06-21"], ["0:1:1", "PCI bridge", "PCI Express Root Port", "1022:14DB rev 00", link(16, 1), link(16, 4), "Root port", "256 of 512 bytes", "IRQ by message (MSI)", "(Standard system devices)", MS, "2006-06-21"], ["1:0:0", "Graphics", "NVIDIA GeForce RTX 4070 SUPER", "10DE:2783 rev A1", link(16, 1), link(16, 4), "Legacy endpoint", "256 of 256 bytes", "IRQ by message (MSI), memory FB000000h", "NVIDIA", "NVIDIA 32.0.15.6590", "2026-10-22"], ["2:0:0", "NVMe", "Standard NVM Express Controller", "144D:A80C rev 00", link(2, 4), link(4, 4), "Endpoint", "256 of 256 bytes", "IRQ by message (MSI)", "Standard NVM Express Controller", MS, "2006-06-21"], ["0:20:3", "ISA bridge", "PCI standard ISA bridge", "1022:790E rev 51", null, null, "PCI", null, null, "(Standard system devices)", MS, "2006-06-21"]),
    acpi: ["ACPI Power Button (PNP0C0C)", "High precision event timer (PNP0103)", "Trusted Platform Module 2.0 (MSFT0101)", "Microsoft Windows Management Interface for ACPI (PNP0C14)"], usbSerials: ["Wooting 60HE: DEMO02B2153"],
  }, [...common, noMe, quiet]),

  forge: () => demoUnit("motherboard", "board", "Micro-Star International Co., Ltd. Z370-A PRO (MS-7B48)", {
    ...every, maker: "Micro-Star International Co., Ltd.", model: "Z370-A PRO (MS-7B48)", version: "1.0", socket: "LGA1151", chipsetId: "8086:A2C9 rev 00", hostBridgeId: "8086:3EC2 rev 07", superIo: "Nuvoton NCT6797D", pcie: "PCIe 3.0 (8.0 GT/s)", usb: "USB 3, xHCI 1.0",
    biosVersion: "7B48v2D", biosDate: "2024-08-09", biosMaker: "American Megatrends Inc.", biosSize: 16, secureBoot: "Off", tpm: "Version 2.0", tpmMaker: "Intel (in the processor or chipset), firmware 11.8.93.4452", microcode: "0xF8", me: "11.8.93.4452 (Consumer SKU)",
    gpuLink: link(16, 1), gpuLinkMax: link(16, 3), memSlots: "4, 2 in use", memMax: 64,
    slots: table(SLOTS, ["PCI_E1", "PCIe 3.0 x16", "x16", "Yes", "NVIDIA GeForce GTX 1080", link(16, 1), link(16, 3), link(16, 3), "Processor", "1:0:0"], free("PCI_E2", "PCIe 3.0 x1", "x1"), free("PCI_E3", "PCIe 3.0 x1", "x1"), free("PCI_E4", "PCIe 3.0 x16", "x4"), free("PCI_E5", "PCIe 3.0 x1", "x1"), free("PCI_E6", "PCIe 3.0 x1", "x1")),
    direct: table(DIRECT, ["Standard NVM Express Controller", "NVMe", link(4, 3), link(4, 4), link(4, 3), "Chipset", "2:0:0"], ["Standard NVM Express Controller", "NVMe", link(2, 3), link(2, 3), link(4, 3), "Chipset", "3:0:0"], ["Intel(R) 200 Series Chipset Family SATA AHCI Controller", "SATA", null, null, null, "Chipset", "0:23:0"]),
    audio: ["Realtek ALC892"], lan: ["Intel(R) Ethernet Connection (2) I219-V"], storage: ["Intel(R) 200 Series Chipset Family SATA AHCI Controller", "Standard NVM Express Controller (NVMe)"], usbControllers: ["Intel(R) USB 3.0 eXtensible Host Controller - 1.0 (Microsoft)"],
    usbPorts: table(PORTS, [1, 1, "USB 3", "USB Receiver", "2.0", "12 Mbit/s", "12 Mbit/s", "98 mA", "Logitech", "046D:C547", MS], empty(1, 2), empty(1, 3), [1, 4, "USB 3", "Backup Plus", "3.0", "480 Mbit/s", "5 Gbit/s", "500 mA", "Seagate", "0BC2:AB24", MS], empty(1, 5, "USB 2"), empty(1, 6, "USB 2")),
    system: "Micro-Star International Co., Ltd. MS-7B48", case: "Desktop", smbios: "3.1", onboard: table(ONBOARD, ["Onboard - Ethernet", "Ethernet", "Yes", "Intel(R) Ethernet Connection (2) I219-V"], ["Onboard - Sound", "Sound", "Yes", null]), serial: "DEMO-07B4816-0004", uuid: "0D3E0F04-0000-4000-8000-000000F04C3E",
    pci: table(PCI, ["0:0:0", "Host bridge", "Intel(R) Host Bridge/DRAM Registers - 3EC2", "8086:3EC2 rev 07", null, null, "Built into the processor or chipset", null, null, "INTEL", "INTEL 10.1.1.44", "1968-07-18"], ["0:1:0", "PCI bridge", "Intel(R) PCIe Controller (x16) - 1901", "8086:1901 rev 07", link(16, 1), link(16, 3), "Root port", "256 of 256 bytes", "IRQ by message (MSI)", "INTEL", "INTEL 10.1.1.44", "1968-07-18"], ["1:0:0", "Graphics", "NVIDIA GeForce GTX 1080", "10DE:1B80 rev A1", link(16, 1), link(16, 3), "Legacy endpoint", "256 of 256 bytes", "IRQ 16, memory DE000000h", "NVIDIA", "NVIDIA 32.0.15.6590", "2026-10-22"], ["0:31:0", "ISA bridge", "Intel(R) 300 Series Chipset Family LPC Controller (Z370) - A2C9", "8086:A2C9 rev 00", null, null, "PCI", null, null, "INTEL", "INTEL 10.1.1.44", "1968-07-18"]),
    acpi: ["ACPI Fan (PNP0C0B)", "ACPI Power Button (PNP0C0C)", "High precision event timer (PNP0103)", "Trusted Platform Module 2.0 (MSFT0101)"], usbSerials: ["Backup Plus: DEMONA8XQ4"], serialPorts: ["Communications Port (COM1)"],
  }, [...common, noAgesa, noDmi, [{ why: "unsupported", say: "None on PCI Express" }, "wifi"]]),

  pebble: () => demoUnit("motherboard", "board", "ASUSTeK COMPUTER INC. UX3405MA", {
    ...every, maker: "ASUSTeK COMPUTER INC.", model: "UX3405MA", version: "1.0", socket: "BGA2049", chipsetId: "8086:7E02 rev 20", hostBridgeId: "8086:7D01 rev 04", pcie: "PCIe 4.0 (16.0 GT/s)", usb: "USB4, xHCI 1.20",
    biosVersion: "UX3405MA.308", biosDate: "2026-06-04", biosMaker: "American Megatrends International, LLC.", biosSize: 32, secureBoot: "On", tpm: "Version 2.0", tpmMaker: "Intel (in the processor or chipset), firmware 18.0.5.2141", microcode: "0x25", me: "18.0.5.2141 (Consumer SKU)",
    memSlots: "8, 8 in use", memMax: 16, slots: table(SLOTS, ["M.2 Slot", "M.2 Socket 3", "x4", "Yes", "WD PC SN560", link(4, 4), link(4, 4), link(4, 4), "Processor", "1:0:0"]),
    audio: ["Realtek (10EC:0294)"], wifi: ["Intel(R) Wi-Fi 6E AX211 160MHz"], storage: ["Standard NVM Express Controller (NVMe)"], usbControllers: ["Intel(R) USB 3.20 eXtensible Host Controller - 1.20 (Microsoft)", "USB4 Host Router"],
    usbPorts: table(PORTS, [1, 1, "USB 3", null, null, null, null, null, null, null, null], [1, 2, "Type-C, USB 3", null, null, null, null, null, null, null, null], [1, 3, "Type-C, USB 3", null, null, null, null, null, null, null, null], [1, 6, "USB 2, inside", "ASUS FHD webcam", "2.0", "480 Mbit/s", "480 Mbit/s", "500 mA", "Shinetech", "3277:0036", MS], [1, 10, "USB 2, inside", "Bluetooth", "2.0", "12 Mbit/s", "12 Mbit/s", "100 mA", "Intel Corporation", "8087:0033", "Intel 23.60.0.1"]),
    system: "ASUSTeK COMPUTER INC. Zenbook 14 OLED UX3405MA", family: "ASUS Zenbook 14 OLED", case: "Notebook", smbios: "3.6", onboard: table(ONBOARD, ["Onboard IGD", "Video", "Yes", "Intel(R) Arc(TM) Graphics"], ["Onboard WLAN", "Wi-Fi", "Yes", "Intel(R) Wi-Fi 6E AX211 160MHz"]), serial: "DEMO-PEBBLE-BOARD", systemSerial: "DEMO-PEBBLE", uuid: "0D3E0BEB-0000-4000-8000-00000000BEB1",
    pci: table(PCI, ["0:0:0", "Host bridge", "Intel(R) Host Bridge/DRAM Registers - 7D01", "8086:7D01 rev 04", null, null, "Built into the processor or chipset", null, null, "INTEL", "INTEL 10.1.46.4", "1968-07-18"], ["0:2:0", "Graphics", "Intel(R) Arc(TM) Graphics", "8086:7D55 rev 08", null, null, "Built into the processor or chipset", "128 of 128 bytes", "IRQ by message (MSI)", "Intel Corporation", "Intel Corporation 32.0.101.6078", "2026-09-18"], ["0:31:0", "ISA bridge", "Intel(R) LPC Controller/eSPI Controller - 7E02", "8086:7E02 rev 20", null, null, "PCI", null, null, "INTEL", "INTEL 10.1.46.4", "1968-07-18"]),
    acpi: ["ACPI Lid (PNP0C0D)", "ACPI Power Button (PNP0C0C)", "Microsoft ACPI-Compliant Embedded Controller (PNP0C09)", "Trusted Platform Module 2.0 (MSFT0101)"], ec: "ASUS embedded controller",
  }, [...laptop, noAgesa, noDmi, [{ why: "unsupported", say: "Nothing else that Windows shows" }, "direct"], [{ why: "unsupported", say: "No graphics card on PCI Express" }, "gpuLink gpuLinkMax"], [{ why: "unsupported", say: "Nothing plugged in now has one" }, "usbSerials"]]),

  comet: () => demoUnit("motherboard", "board", "ASUSTeK COMPUTER INC. GA403UV", {
    ...every, maker: "ASUSTeK COMPUTER INC.", model: "GA403UV", version: "1.0", socket: "FP8", chipsetId: "1022:790E rev 51", hostBridgeId: "1022:14E8 rev 00", pcie: "PCIe 4.0 (16.0 GT/s)", usb: "USB4, xHCI 1.20",
    biosVersion: "GA403UV.317", biosDate: "2026-07-01", biosMaker: "American Megatrends International, LLC.", biosSize: 32, secureBoot: "On", tpm: "Version 2.0", tpmMaker: "AMD (in the processor), firmware 6.24.0.6", microcode: "0xA705208",
    gpuLink: link(8, 1), gpuLinkMax: link(8, 4), memSlots: "4, 4 in use", memMax: 32, slots: table(SLOTS, ["M.2 Slot", "M.2 Socket 3", "x4", "Yes", "Micron 2400 NVMe SSD", link(4, 4), link(4, 4), link(4, 4), "Processor", "2:0:0"]),
    direct: table(DIRECT, ["NVIDIA GeForce RTX 4060 Laptop GPU", "Graphics", link(8, 1), link(8, 4), link(8, 4), "Processor", "1:0:0"], ["MediaTek Wi-Fi 6E MT7922 (RZ616) 160MHz", "Network", link(1, 2), link(1, 2), link(1, 4), "Processor", "3:0:0"]),
    audio: ["Realtek (10EC:0285)"], wifi: ["MediaTek Wi-Fi 6E MT7922 (RZ616) 160MHz"], storage: ["Standard NVM Express Controller (NVMe)"], usbControllers: ["AMD USB 3.10 eXtensible Host Controller - 1.20 (Microsoft)", "USB4 Host Router"],
    usbPorts: table(PORTS, empty(1, 1), empty(1, 2), [1, 3, "Type-C, USB 3", null, null, null, null, null, null, null, null], [2, 1, "Type-C, USB 3", null, null, null, null, null, null, null, null], [2, 4, "USB 2, inside", "N-KEY Device", "2.0", "12 Mbit/s", "12 Mbit/s", "100 mA", "ASUSTeK", "0B05:19B6", MS]),
    system: "ASUSTeK COMPUTER INC. ROG Zephyrus G14 GA403UV", family: "ROG Zephyrus G14", case: "Notebook", smbios: "3.7", onboard: table(ONBOARD, ["Onboard IGD", "Video", "Yes", "AMD Radeon(TM) 780M Graphics"], ["Onboard WLAN", "Wi-Fi", "Yes", "MediaTek Wi-Fi 6E MT7922 (RZ616) 160MHz"]), serial: "DEMO-COMET-BOARD", systemSerial: "DEMO-COMET", uuid: "0D3E0C0E-0000-4000-8000-00000000C0E7",
    pci: table(PCI, ["0:0:0", "Host bridge", "PCI standard host CPU bridge", "1022:14E8 rev 00", null, null, "Built into the processor or chipset", null, null, "(Standard system devices)", MS, "2006-06-21"], ["1:0:0", "Graphics", "NVIDIA GeForce RTX 4060 Laptop GPU", "10DE:28E0 rev A1", link(8, 1), link(8, 4), "Legacy endpoint", "256 of 256 bytes", "IRQ by message (MSI)", "NVIDIA", "NVIDIA 32.0.15.8142", "2026-10-02"]),
    acpi: ["ACPI Lid (PNP0C0D)", "ACPI Power Button (PNP0C0C)", "Microsoft ACPI-Compliant Embedded Controller (PNP0C09)"], ec: "ASUS embedded controller",
  }, [...laptop, noMe, quiet, [{ why: "unsupported", say: "Windows shows none" }, "chipsetLink"], [{ why: "unsupported", say: "Nothing plugged in now has one" }, "usbSerials"], [{ why: "unsupported", say: "It's built into the processor" }, "chipset"]]),
};

export const motherboardUnits = (pc: DemoPc): UnitFacts[] => [units[pc]()];
