// The demo PCs' graphics chips, as Rig's helper answers for them. The cards are real models and their figures are what such
// cards show; the serial numbers and the like are made up.
import type { FactValue, NoValue, UnitFacts } from "../../sheet/model";

type Facts = Record<string, FactValue | NoValue>;
const no = (say: string): NoValue => ({ why: "unsupported", say });
const all = (ids: string[], v: NoValue): Facts => Object.fromEntries(ids.map((id) => [`gpu.${id}`, v]));

/** What Windows says of any chip on a PC that starts the new way. */
const windows = (d: { version: string; number: string; date: string; provider: string; inf: string; section: string }): Facts => ({
  "gpu.driver.version": d.version, "gpu.driver.windows": d.number, "gpu.driver.date": d.date, "gpu.driver.signature": "WHQL", "gpu.driver.kind": "DCH", "gpu.driver.wddm": "3.2", "gpu.driver.scheduling": "On",
  "gpu.driver.provider": d.provider, "gpu.driver.installed": d.date, "gpu.driver.inf": d.inf, "gpu.driver.section": d.section,
  "gpu.driver.registry": "HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0000",
  "gpu.rebar.above4g": true, "gpu.rebar.csm": true, "gpu.rebar.gpt": true, "gpu.rebar.os64": true, "gpu.rebar.uefi": true, "gpu.uefi": true,
});

interface Nvidia {
  name: string; ids: string; arch: string; bios: string; shaders: number; rt: number; ai: number; vram: number; shared: number; maker: string; bus: string; rate: string;
  base: number; boost: number; max: number; memory: string; power: [now: number, usual: number, low: number, high: number]; card: string; slot: string; bar1: number; part: string; branch: string;
}
const nvidia = (c: Nvidia): Facts => ({
  "gpu.name": c.name, "gpu.ids": c.ids, "gpu.revision": "A1", "gpu.arch": c.arch, "gpu.bios": c.bios,
  "gpu.shaders": c.shaders, "gpu.tmus": no("NVIDIA's driver doesn't say for this one"), "gpu.rops": no("NVIDIA's driver doesn't say for this one"), "gpu.computeUnits": no("NVIDIA's driver doesn't say for this one"),
  "gpu.rtCores": c.rt || no("This chip has no ray tracing cores"), "gpu.aiCores": c.ai || no("This chip has no AI cores"),
  "gpu.memory.size": c.vram, "gpu.memory.shared": c.shared, "gpu.memory.type": no("NVIDIA's driver doesn't say for this one"), "gpu.memory.maker": c.maker, "gpu.memory.bus": c.bus, "gpu.memory.rate": c.rate, "gpu.memory.ecc": no("This card's memory has none"),
  "gpu.bus.card": c.card, "gpu.bus.slot": c.slot, "gpu.bus.reach": c.card, "gpu.bus.now": `PCIe 1.1 ${c.card.split(" ").pop()}, resting`, "gpu.bus.limit": c.card === c.slot ? "Nothing: the card and the slot match" : `The card: the slot goes up to ${c.slot.replace(/ x\d+$/, "")}`,
  "gpu.bus.location": "Bus 1, device 0, function 0 (1:0:0)",
  "gpu.clock.base": c.base, "gpu.clock.boost": c.boost, "gpu.clock.defaultBase": c.base, "gpu.clock.defaultBoost": c.boost, "gpu.clock.game": no("NVIDIA doesn't give one"), "gpu.clock.overclock": no("NVIDIA's driver doesn't say for this one"),
  "gpu.clock.max": c.max, "gpu.clock.shader": no("Its shaders run at the GPU clock"), "gpu.clock.curve": no("NVIDIA doesn't tell apps how to read it"),
  "gpu.clock.states": { cols: ["Level", "GPU", "Memory data clock"], rows: [["P0", `210 to ${c.max} MHz`, c.memory], ["P8", `210 to ${c.max} MHz`, "405 MHz"]] },
  "gpu.limit.power": c.power[0], "gpu.limit.powerDefault": c.power[1], "gpu.limit.powerMin": c.power[2], "gpu.limit.powerMax": c.power[3], "gpu.limit.powerRange": no("NVIDIA's driver doesn't say for this one"),
  "gpu.limit.temp": 83, "gpu.limit.tempRange": "65 to 88°C", "gpu.limit.tempMax": 90, "gpu.limit.tempSlowdown": 95, "gpu.limit.tempShutdown": 100, "gpu.limit.tempMemory": no("NVIDIA's driver doesn't say for this one"), "gpu.limit.fan": "30% to 100%, 2 fans",
  "gpu.rebar.on": c.bar1 > 256, "gpu.rebar.hardware": no("NVIDIA's driver doesn't say for this one"), "gpu.rebar.bar0": 16, "gpu.rebar.bar1": c.bar1, "gpu.rebar.bar2": 32,
  "gpu.driver.branch": c.branch, "gpu.driver.firmware": no("NVIDIA's driver doesn't say for this one"),
  "gpu.hdcp": "Supported", "gpu.sli": "Off: it's the only NVIDIA card", "gpu.external": false,
  "gpu.board.part": c.part, "gpu.board.biosDate": no("NVIDIA's driver doesn't say for this one"), "gpu.board.inforom": "G001.0000.03.03", "gpu.board.serial": no("NVIDIA's driver doesn't say for this one"), "gpu.board.uuid": "GPU-00000000-0000-0000-0000-000000000000",
  "gpu.timings": no("NVIDIA doesn't let programs see them"),
});

/** A chip inside the processor. */
const inside = (who: string): Facts => ({
  ...all(["memory.type", "memory.maker", "memory.bus", "memory.rate", "memory.ecc"], no("It uses the PC's own memory")),
  ...all(["bus.card", "bus.slot", "bus.reach", "bus.now", "bus.limit"], no("It's inside the processor, not in a slot")),
  ...all(["rebar.on", "rebar.hardware"], no("It uses the PC's own memory, which the processor always reaches in full")),
  ...all(["bios", "limit.fan", "board.part", "board.biosDate", "board.serial", "board.uuid", "timings"], no("It's part of the processor")),
  ...all(["arch", "tmus", "rops", "rtCores", "aiCores", "clock.base", "clock.boost", "clock.game", "clock.defaultBase", "clock.defaultBoost", "clock.overclock", "clock.curve", "clock.states", "limit.power", "limit.powerDefault", "limit.powerMin", "limit.powerMax", "limit.powerRange",
    "limit.temp", "limit.tempRange", "limit.tempMax", "limit.tempSlowdown", "limit.tempShutdown", "limit.tempMemory", "driver.branch", "driver.firmware"], no(`${who}'s driver doesn't say for this one`)),
  "gpu.uefi": no("It has no video BIOS of its own: the board's BIOS starts it"), "gpu.clock.shader": no("Its shaders run at the GPU clock"), "gpu.board.inforom": no("Only NVIDIA cards have one"),
  "gpu.sli": no("It's inside the processor, so there's no second one to link"), "gpu.external": false, "gpu.hdcp": no(`${who}'s driver only tells the app that plays the film`), "gpu.rebar.bar2": no("It has no such window"),
});

const unit = (id: string, name: string, facts: Facts, main = true): UnitFacts => ({ part: "gpu", id, name, ...(main ? { main } : {}), facts });

export function gpuUnits(pc: "atlas" | "pebble" | "comet" | "forge"): UnitFacts[] {
  if (pc === "atlas") {
    const name = "NVIDIA GeForce RTX 4070 SUPER";
    return [unit("PCI\\VEN_10DE&DEV_2783&SUBSYS_51331462&REV_A1\\4&2D78AB8F&0&0008", name, {
      ...windows({ version: "565.90", number: "32.0.15.6590", date: "2026-10-22", provider: "NVIDIA", inf: "oem42.inf", section: "Section231" }),
      ...nvidia({ name, ids: "10DE 2783 - 1462 5133", arch: "Ada Lovelace", bios: "95.04.69.00.F4", shaders: 7168, rt: 56, ai: 224, vram: 12288, shared: 16254, maker: "Micron", bus: "192 bit", rate: "21 Gbps", base: 1980, boost: 2505, max: 3105,
        memory: "10501 MHz", power: [220, 220, 100, 242], card: "PCIe 4.0 x16", slot: "PCIe 4.0 x16", bar1: 16384, part: "602-V513-02S", branch: "r565_85" }),
      "gpu.outputs": ["LG 27GP850 (DisplayPort)", "Dell P2422H (HDMI)"],
    })];
  }
  if (pc === "forge") {
    const name = "NVIDIA GeForce GTX 1080";
    return [unit("PCI\\VEN_10DE&DEV_1B80&SUBSYS_33621462&REV_A1\\4&2283F625&0&0008", name, {
      ...windows({ version: "565.90", number: "32.0.15.6590", date: "2026-10-22", provider: "NVIDIA", inf: "oem18.inf", section: "Section084" }),
      ...nvidia({ name, ids: "10DE 1B80 - 1462 3362", arch: "Pascal", bios: "86.04.3B.00.83", shaders: 2560, rt: 0, ai: 0, vram: 8192, shared: 8159, maker: "Micron", bus: "256 bit", rate: "10 Gbps", base: 1709, boost: 1848, max: 2025,
        memory: "5005 MHz", power: [240, 240, 120, 291], card: "PCIe 3.0 x16", slot: "PCIe 3.0 x16", bar1: 256, part: "602-V336-08S", branch: "r565_85" }),
      "gpu.outputs": ["ASUS VG248 (DisplayPort)"],
    })];
  }
  if (pc === "comet") {
    const card = "NVIDIA GeForce RTX 4060 Laptop GPU", chip = "AMD Radeon(TM) 780M Graphics";
    return [
      unit("PCI\\VEN_1002&DEV_15BF&SUBSYS_3AB31043&REV_C1\\4&1B3D8C77&0&0041", chip, {
        ...windows({ version: "26.8.1", number: "32.0.21025.1024", date: "2026-08-14", provider: "Advanced Micro Devices, Inc.", inf: "oem12.inf", section: "ati2mtag_Phoenix" }), ...inside("AMD"),
        "gpu.name": chip, "gpu.ids": "1002 15BF - 1043 3AB3", "gpu.revision": "C1", "gpu.shaders": 768, "gpu.tmus": 48, "gpu.computeUnits": 12, "gpu.memory.size": 512, "gpu.memory.shared": 7889, "gpu.clock.max": 2700,
        "gpu.bus.location": "Bus 101, device 0, function 0 (101:0:0)", "gpu.rebar.bar0": 256, "gpu.rebar.bar1": 2, "gpu.rebar.bar2": 0.5, "gpu.outputs": ["Built-in display (built in)"],
      }, false),
      unit("PCI\\VEN_10DE&DEV_28E0&SUBSYS_3AB31043&REV_A1\\4&1F3E5C2A&0&0009", card, {
        ...windows({ version: "581.42", number: "32.0.15.8142", date: "2026-10-02", provider: "NVIDIA", inf: "oem31.inf", section: "Section402" }),
        ...nvidia({ name: card, ids: "10DE 28E0 - 1043 3AB3", arch: "Ada Lovelace", bios: "95.07.31.00.2B", shaders: 3072, rt: 24, ai: 96, vram: 8188, shared: 7889, maker: "Samsung", bus: "128 bit", rate: "16 Gbps", base: 1890, boost: 2370, max: 3105,
          memory: "8001 MHz", power: [90, 80, 5, 115], card: "PCIe 4.0 x8", slot: "PCIe 4.0 x8", bar1: 8192, part: "2G2-2A00", branch: "r580_95" }),
        "gpu.uefi": no("Can only be told for the card the PC starts its picture on"), "gpu.limit.fan": no("NVIDIA's driver doesn't say for this one"), "gpu.outputs": ["None"],
      }),
    ];
  }
  const name = "Intel Arc Graphics";
  return [unit("PCI\\VEN_8086&DEV_7D55&SUBSYS_1D631043&REV_08\\3&11583659&0&10", name, {
    ...windows({ version: "32.0.101.6078", number: "32.0.101.6078", date: "2026-09-18", provider: "Intel Corporation", inf: "oem9.inf", section: "iMTL_w10_DS" }), ...inside("Intel"),
    "gpu.name": name, "gpu.ids": "8086 7D55 - 1043 1D63", "gpu.revision": "08", "gpu.shaders": 1024, "gpu.computeUnits": 8, "gpu.memory.size": 128, "gpu.memory.shared": 7969, "gpu.clock.max": 2250,
    "gpu.bus.location": "Bus 0, device 2, function 0 (0:2:0)", "gpu.rebar.bar0": 16, "gpu.rebar.bar1": 256, "gpu.outputs": ["Built-in display (built in)"],
  })];
}
