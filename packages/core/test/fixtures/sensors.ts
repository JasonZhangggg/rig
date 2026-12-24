// Snapshots as Rig's helper sends them, with the names LibreHardwareMonitor 0.9.6 and Rig's own readers (GpuSensors.cs,
// ExtraSensors.cs) give. A sensor's id holds "/rig/" when it's Rig's own.
import type { HardwareKind, Inventory, Sensor, SensorType, Snapshot } from "../../src";

type Row = [type: SensorType, name: string, value: number | null, text?: string];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
export const sensorsOf = (id: string, hw: HardwareKind, hwName: string, theirs: Row[], own: Row[] = []): Sensor[] =>
  [...theirs.map((r) => [r, ""] as const), ...own.map((r) => [r, "/rig"] as const)].map(([[type, name, value, text], rig]) => ({ id: `${id}${rig}/${type}/${slug(name)}`, hw, hwName, type, name, value, ...(text ? { text } : {}) }));
export const snapOf = (sensors: Sensor[]): Snapshot => ({ at: 1_798_100_000_000, sensors, game: null, elevated: true, driver: { installed: true, version: "2.0.1" } });

/** Jason's RTX 3070 at rest: every figure on GPU-Z's Sensors tab in his screenshot of 2026-12-24. The ones past where it scrolls are invented. */
export const rtx3070Sensors = sensorsOf("/gpu-nvidia/0", "gpu", "NVIDIA GeForce RTX 3070", [
  ["temperature", "GPU Core", 32.2], ["temperature", "GPU Hot Spot", 43.3],
  ["clock", "GPU Core", 210], ["clock", "GPU Memory", 405], ["clock", "GPU Video", 555],
  ["fan", "GPU Fan 1", 1204], ["fan", "GPU Fan 2", 1201], ["control", "GPU Fan 1", 30], ["control", "GPU Fan 2", 30],
  ["load", "GPU Core", 3], ["load", "GPU Memory Controller", 27], ["load", "GPU Video Engine", 0], ["load", "GPU Bus", 0], ["load", "GPU Power", 10.3], ["load", "GPU Board Power", 10.1], ["load", "GPU Memory", 12.2],
  ["voltage", "GPU Core Voltage", 0.725], ["power", "GPU Package", 22.7], ["throughput", "GPU PCIe Rx", 1_200_000], ["throughput", "GPU PCIe Tx", 300_000],
  ["data", "GPU Memory Free", 7.022], ["data", "GPU Memory Used", 0.978], ["data", "GPU Memory Total", 8], ["data", "D3D Dedicated Memory Used", 0.86], ["data", "D3D Shared Memory Used", 0.112],
  ["load", "D3D 3D", 2.8], ["load", "D3D Copy", 0], ["load", "D3D Video Decode", 0], ["load", "D3D Video Encode", 0],
], [
  ["clock", "GPU Memory Clock", 101.25], ["state", "PerfCap Reason", 16, "Idle"], ["load", "GPU Video Encoder", 0], ["load", "GPU Video Decoder", 0],
  ["state", "Performance State", 8, "P8"], ["state", "PCIe Link", 116, "PCIe x16 1.1"], ["factor", "PCIe Replays", 0],
  ["power", "GPU Chip Power", 6.4], ["power", "PWR_SRC Power", 16.3], ["voltage", "PWR_SRC Voltage", 12.1], ["power", "MVDDC Power", 5.2],
  ["power", "PCIe Slot Power", 5.1], ["voltage", "PCIe Slot Voltage", 12.1], ["power", "8-Pin #1 Power", 17.6], ["voltage", "8-Pin #1 Voltage", 12.2], ["current", "8-Pin #1 Current", 1.44],
]);

/** His processor's own graphics, as LibreHardwareMonitor's reader for Intel's built-in chips gives them (values invented). */
export const uhd630Sensors = sensorsOf("/gpu-intel-integrated/uhd630", "gpu", "Intel(R) UHD Graphics 630", [
  ["power", "GPU Power", 0.1], ["data", "D3D Dedicated Memory Used", 0], ["data", "D3D Shared Memory Used", 0.05], ["load", "D3D 3D", 0], ["load", "D3D Copy", 0], ["load", "D3D Video Decode", 0],
]);

/** An RX 6800 XT in a game, by what ADL gives for its family (values invented). */
export const rx6800xtSensors = sensorsOf("/gpu-amd/0", "gpu", "AMD Radeon RX 6800 XT", [
  ["temperature", "GPU Core", 66], ["temperature", "GPU Memory", 78], ["temperature", "GPU VR VDDC", 64], ["temperature", "GPU Hot Spot", 84],
  ["clock", "GPU Core", 2310], ["clock", "GPU SoC", 1200], ["clock", "GPU Memory", 1990], ["fan", "GPU Fan", 1410], ["control", "GPU Fan", 41],
  ["voltage", "GPU Core", 1.05], ["load", "GPU Core", 98], ["load", "GPU Memory", 61], ["power", "GPU Package", 248], ["factor", "Fullscreen FPS", 141],
  ["data", "GPU Memory Used", 9.1], ["data", "GPU Memory Total", 16], ["data", "D3D Dedicated Memory Used", 8.9], ["data", "D3D Shared Memory Used", 0.3], ["load", "D3D 3D", 97],
], [["temperature", "GPU SoC VRM", 58], ["current", "GPU Core", 214], ["state", "PerfCap Reason", 1, "Power limit"]]);

/** An Arc A770 in a game, by what Intel's control library gives (values invented). */
export const arcA770Sensors = sensorsOf("/gpu-intel/0", "gpu", "Intel(R) Arc(TM) A770 Graphics", [
  ["temperature", "GPU Core", 68], ["temperature", "GPU Memory", 76], ["clock", "GPU Core", 2400], ["clock", "GPU Memory", 2187], ["voltage", "GPU Core", 1.02], ["power", "GPU Package", 178], ["power", "GPU Total", 214],
  ["load", "GPU Core", 97], ["load", "GPU Render/Compute", 97], ["load", "GPU Media", 0], ["data", "GPU Memory Used", 7.4], ["throughput", "GPU Memory Read", 9.1e10], ["fan", "GPU Fan 1", 1620], ["fan", "GPU Fan 2", 1610],
], [["power", "8-Pin #1 Power", 96], ["voltage", "8-Pin #1 Voltage", 12.05], ["state", "PerfCap Reason", 1, "Power limit"], ["clock", "GPU Core (Effective)", 2388]]);

/** His i7-9700 at light work: LibreHardwareMonitor's names on a chip without hyper-threading (values invented). */
export const i7_9700Sensors = sensorsOf("/intelcpu/0", "cpu", "Intel Core i7-9700", [
  ...Array.from({ length: 8 }, (_, i): Row => ["temperature", `CPU Core #${i + 1}`, 38 + i]), ["temperature", "CPU Package", 46], ["temperature", "Core Max", 45], ["temperature", "Core Average", 41.5],
  ...Array.from({ length: 8 }, (_, i): Row => ["temperature", `CPU Core #${i + 1} Distance to TjMax`, 62 - i]),
  ["load", "CPU Total", 9], ["load", "CPU Core Max", 31], ...Array.from({ length: 8 }, (_, i): Row => ["load", `CPU Core #${i + 1}`, 4 + i]),
  ["clock", "Bus Speed", 100], ...Array.from({ length: 8 }, (_, i): Row => ["clock", `CPU Core #${i + 1}`, 4500]),
  ["voltage", "CPU Core", 1.21], ...Array.from({ length: 8 }, (_, i): Row => ["voltage", `CPU Core #${i + 1}`, 1.21]), ["power", "CPU Package", 24], ["power", "CPU Cores", 18], ["power", "CPU Memory", 1.4],
], [["state", "CPU Limit Reasons", 0, "None"], ["factor", "Cores Held Back", 0], ["state", "Cores Too Hot", 0, "None"], ["clock", "Cores (Average Effective)", 410], ["load", "CPU Utility", 13.7],
  ...Array.from({ length: 8 }, (_, i): Row => ["clock", `CPU Core #${i + 1} (Effective)`, 410]), ...Array.from({ length: 8 }, (_, i): Row => ["factor", `CPU Core #${i + 1} Multiplier`, 45])]);

/** Two drives of one model and an Optane module, each with a number of its own. */
export const driveSensors = [0, 1].flatMap((n) => sensorsOf(`/nvme/${n}`, "storage", "Samsung SSD 980 1TB", [["temperature", "Composite Temperature", 40 + n], ["temperature", "Temperature #1", 44], ["load", "Total Activity", 2], ["throughput", "Read Rate", 1e6], ["data", "Data Written", 9100]]))
  .concat(sensorsOf("/nvme/2", "storage", "INTEL MEMPEK1J016GAL", [["temperature", "Composite Temperature", 38]]));

/** Jason's PC as the inventory lists it, down to what the sensors need. */
export const jasonsPc = (): Inventory => ({
  machine: { id: "jason", hostname: "JASON-PC", manufacturer: "Micro-Star International Co., Ltd.", model: "MS-7B48", kind: "tower", os: { name: "Windows 11", version: "25H2", build: "26200" } },
  cpu: { name: "Intel(R) Core(TM) i7-9700 CPU @ 3.00GHz", cores: 8, threads: 8, maxClockMhz: 3000 },
  gpus: [{ name: "NVIDIA GeForce RTX 3070", vendor: "nvidia", vramMb: 8192, integrated: false }, { name: "Intel(R) UHD Graphics 630", vendor: "intel", integrated: true }],
  board: { manufacturer: "Micro-Star International Co., Ltd.", product: "Z370 GAMING PLUS (MS-7B61)", biosVersion: "A.C0" },
  memory: { totalMb: 32768, modules: [] },
  disks: [0, 1].map((number) => ({ model: "Samsung SSD 980 1TB", sizeGb: 1000, media: "nvme" as const, number })).concat([{ model: "INTEL MEMPEK1J016GAL", sizeGb: 14, media: "nvme", number: 2 }]),
  volumes: [{ letter: "C:", sizeGb: 930, freeGb: 300, disk: 0 }], displays: [],
});

/**
 * A sensor for each line of the readings tables that none of the PCs above has, by the part's table: names as
 * LibreHardwareMonitor's source and GpuSensors.cs write them.
 */
export const rarerSensors: Partial<Record<string, [type: SensorType, name: string][]>> = {
  gpu: [
    ["power", "12VHPWR Pin 1"], ["voltage", "12VHPWR Pin 1"], ["current", "12VHPWR Pin 1"], ["power", "GPU Chip Output Power"], ["power", "GPU ASIC"], ["power", "GPU Whole Card"], ["power", "GPU PPT"], ["power", "GPU SoC"],
    ["power", "GPU Shared Limit"], ["clock", "GPU Shader"], ["data", "D3D Shared Memory Free"], ["throughput", "GPU Memory Write"], ["temperature", "GPU Shader Block"], ["temperature", "GPU Liquid 1"], ["temperature", "GPU Intake Air"],
    ["voltage", "GPU Memory"], ["current", "GPU SoC"], ["load", "GPU Temperature Limit Used"], ["load", "GPU Extra Voltage Used"],
  ],
  cpu: [["temperature", "Core (Tctl)"], ["voltage", "LDO VDD"], ["power", "SoC"], ["power", "Misc Power"], ["current", "SoC"], ["load", "GFX"]],
  ram: [["data", "Capacity"]],
  motherboard: [["temperature", "T Sensor"], ["voltage", "CPU System Agent"], ["current", "CPU"]],
  ssd: [["data", "Data Read"], ["factor", "Power On Count"]],
  fans: [["fan", "CPU Fan"], ["fan", "Pump"], ["control", "Pump"], ["temperature", "Coolant"], ["flow", "Flow"], ["voltage", "Pump"], ["current", "Pump"], ["power", "Pump"], ["conductivity", "Conductivity"], ["noise", "GRID Noise"]],
  battery: [["temperature", "Battery Temperature"]],
  psu: [["power", "Total Output"], ["power", "Total watts"], ["level", "PSU Efficiency"], ["voltage", "+12V"], ["current", "+12V"], ["power", "+12V"], ["temperature", "Case"], ["fan", "Case"], ["timespan", "Total uptime"]],
};
