// Graphics chips as Rig's helper answers for them.
import type { UnitFacts } from "../../../src";

const windows = (version: string, number: string, date: string): UnitFacts["facts"] => ({
  "gpu.driver.version": version, "gpu.driver.windows": number, "gpu.driver.date": date, "gpu.driver.signature": "WHQL", "gpu.driver.kind": "DCH", "gpu.driver.wddm": "3.2",
  "gpu.rebar.gpt": true, "gpu.rebar.os64": true, "gpu.rebar.uefi": true, "gpu.rebar.csm": true, "gpu.rebar.above4g": true,
});
const no = (why: "unsupported" | "asleep", say?: string) => ({ why, ...(say ? { say } : {}) });

/** Jason's own card: every figure GPU-Z 2.69 shows for it is as in his screenshots of 2026-12-24. Those GPU-Z doesn't show are invented, and marked. */
export const rtx3070: UnitFacts = {
  part: "gpu", id: "PCI\\VEN_10DE&DEV_2484&SUBSYS_146B10DE&REV_A1\\4&2283F625&0&0008", name: "NVIDIA GeForce RTX 3070", main: true,
  facts: {
    ...windows("621.47", "32.0.16.2147", "2026-11-28"),
    "gpu.name": "NVIDIA GeForce RTX 3070", "gpu.revision": "A1", "gpu.arch": "Ampere", "gpu.bios": "94.04.3A.40.6A", "gpu.uefi": true, "gpu.ids": "10DE 2484 - 10DE 146B",
    "gpu.shaders": 5888, "gpu.rops": 96, "gpu.tmus": no("unsupported"), "gpu.computeUnits": no("unsupported"), "gpu.rtCores": 46, "gpu.aiCores": 184,
    "gpu.memory.size": 8192, "gpu.memory.type": no("unsupported"), "gpu.memory.maker": "Samsung", "gpu.memory.bus": "256 bit", "gpu.memory.rate": "14 Gbps",
    "gpu.memory.shared": 16345, // invented
    "gpu.memory.ecc": no("unsupported", "This card's memory has none"),
    "gpu.bus.card": "PCIe 4.0 x16", "gpu.bus.slot": "PCIe 3.0 x16", "gpu.bus.reach": "PCIe 3.0 x16", "gpu.bus.now": "PCIe 1.1 x16, resting", "gpu.bus.location": "Bus 1, device 0, function 0 (1:0:0)",
    "gpu.bus.limit": "The slot and the processor behind it go up to PCIe 3.0, and the card to 4.0. They work together at the slower of the two",
    "gpu.clock.base": 1500, "gpu.clock.boost": 1725, "gpu.clock.defaultBase": 1500, "gpu.clock.defaultBoost": 1725, "gpu.clock.game": no("unsupported"),
    "gpu.clock.max": 2100, // invented, as are the limits below
    "gpu.limit.power": 220, "gpu.limit.powerDefault": 220, "gpu.limit.powerMin": 100, "gpu.limit.powerMax": 240, "gpu.limit.powerRange": no("unsupported"),
    "gpu.limit.temp": 83, "gpu.limit.tempMax": 93, "gpu.limit.tempSlowdown": 95, "gpu.limit.tempShutdown": 98,
    "gpu.driver.scheduling": "On", "gpu.sli": "Off: it's the only NVIDIA card", "gpu.hdcp": "Supported", "gpu.outputs": ["DELL S2721DGF (DisplayPort)"], // invented
    "gpu.rebar.on": false, "gpu.rebar.hardware": no("unsupported"), "gpu.rebar.bar0": 16, "gpu.rebar.bar1": 256, "gpu.rebar.bar2": 32,
    "gpu.board.serial": "0000000000000", // invented
  },
};

/** The chip inside an i7-9700. Invented values, in the shape the helper gives. */
export const uhd630: UnitFacts = {
  part: "gpu", id: "PCI\\VEN_8086&DEV_3E98&SUBSYS_7B481462&REV_02\\3&11583659&0&10", name: "Intel(R) UHD Graphics 630",
  facts: {
    ...windows("31.0.101.2130", "31.0.101.2130", "2024-07-01"),
    "gpu.name": "Intel(R) UHD Graphics 630", "gpu.revision": "02", "gpu.ids": "8086 3E98 - 1462 7B48", "gpu.shaders": 192, "gpu.memory.size": 128, "gpu.memory.shared": 16345,
    "gpu.memory.type": no("unsupported", "It uses the PC's own memory"), "gpu.memory.rate": no("unsupported", "It uses the PC's own memory"), "gpu.memory.bus": no("unsupported", "It uses the PC's own memory"),
    "gpu.bus.card": no("unsupported", "It's inside the processor, not in a slot"),
    "gpu.rebar.on": no("unsupported", "It uses the PC's own memory, which the processor always reaches in full"), "gpu.rebar.hardware": no("unsupported", "It uses the PC's own memory, which the processor always reaches in full"),
  },
};

/** A Sapphire RX 6700 XT with Resizable BAR on and its memory raised. Invented values, in the shape the helper gives. */
export const rx6700xt: UnitFacts = {
  part: "gpu", id: "PCI\\VEN_1002&DEV_73DF&SUBSYS_445E1DA2&REV_C1\\6&2B3A6E4D&0&00000019", name: "AMD Radeon RX 6700 XT", main: true,
  facts: {
    ...windows("26.11.1", "32.0.23033.1002", "2026-11-12"),
    "gpu.name": "AMD Radeon RX 6700 XT", "gpu.revision": "C1", "gpu.arch": no("unsupported"), "gpu.bios": "020.001.000.056.017223", "gpu.ids": "1002 73DF - 1DA2 445E",
    "gpu.shaders": 2560, "gpu.tmus": 160, "gpu.computeUnits": 40, "gpu.rops": no("unsupported"), "gpu.rtCores": no("unsupported"),
    "gpu.memory.size": 12272, "gpu.memory.type": "GDDR6", "gpu.memory.maker": "Samsung", "gpu.memory.bus": no("unsupported"), "gpu.memory.rate": no("unsupported"),
    "gpu.bus.card": "PCIe 4.0 x16", "gpu.bus.slot": "PCIe 4.0 x16", "gpu.bus.reach": "PCIe 4.0 x16", "gpu.bus.now": "PCIe 4.0 x16",
    "gpu.clock.max": 2622, "gpu.clock.overclock": "Memory +100 MHz", "gpu.limit.powerRange": "-6% to +15%, now +10%",
    "gpu.rebar.on": true, "gpu.rebar.hardware": no("unsupported"), "gpu.rebar.bar0": 16384, "gpu.rebar.bar1": 256, "gpu.rebar.bar2": 1,
    "gpu.board.part": "113-1E4451U-O5A",
  },
};

/** A laptop's second chip, resting. */
export const rtx4060Laptop: UnitFacts = {
  part: "gpu", id: "PCI\\VEN_10DE&DEV_28E0&SUBSYS_3AB31043&REV_A1\\4&1F3E5C2A&0&0009", name: "NVIDIA GeForce RTX 4060 Laptop GPU", main: true,
  facts: {
    ...windows("581.42", "32.0.15.8142", "2026-10-02"),
    "gpu.name": "NVIDIA GeForce RTX 4060 Laptop GPU", "gpu.revision": "A1", "gpu.ids": "10DE 28E0 - 1043 3AB3", "gpu.memory.size": 8188,
    "gpu.bios": no("asleep"), "gpu.shaders": no("asleep"), "gpu.clock.base": no("asleep"), "gpu.clock.boost": no("asleep"), "gpu.limit.power": no("asleep"), "gpu.limit.powerDefault": no("asleep"), "gpu.memory.maker": no("asleep"),
    "gpu.rebar.on": true, "gpu.rebar.bar0": 16, "gpu.rebar.bar1": 8192, "gpu.rebar.bar2": 32,
  },
};
