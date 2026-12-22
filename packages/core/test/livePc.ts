// A desktop as LibreHardwareMonitor 0.9.6 names its sensors, over a pretend helper link and a clock the test moves.
import { LocalClient, MemoryStore, type HelperLink, type Inventory, type Sensor, type Snapshot, type SystemFacts, type PC } from "../src";
import { fixtures } from "../src/demo";

export const inv = (over: Partial<Inventory> = {}): Inventory => ({
  machine: { id: "jason", hostname: "DESKTOP-HMMU4KO", manufacturer: "Micro-Star International Co., Ltd.", model: "MS-7B48", kind: "tower", os: { name: "Windows 11 Pro", version: "24H2", build: "26100.4000" } },
  cpu: { name: "Intel(R) Core(TM) i7-8700K CPU @ 3.70GHz", cores: 6, threads: 12, maxClockMhz: 3696 },
  gpus: [{ name: "NVIDIA GeForce GTX 1080", vendor: "nvidia", vramMb: 8192, driverVersion: "581.80", driverDate: "Nov 4, 2025", integrated: false }],
  board: { manufacturer: "Micro-Star International Co., Ltd.", product: "Z370-A PRO (MS-7B48)", biosVersion: "2.D0", biosDate: "Jun 2021" },
  memory: { totalMb: 16384, slotsTotal: 4, modules: [{ capacityMb: 8192, speedMhz: 3200, slot: "DIMMA2" }, { capacityMb: 8192, speedMhz: 3200, slot: "DIMMB2" }] },
  disks: [
    { model: "CT500MX500SSD1", media: "ssd", sizeGb: 500, number: 0, status: "healthy", healthPercent: 55 },
    { model: "INTEL MEMPEK1J016GAH", media: "nvme", sizeGb: 14, number: 1, status: "healthy", healthPercent: 100, pciVendor: "8086" },
    { model: "0X331111900329A0SEA000050000001T00025000", media: "nvme", sizeGb: 960, number: 2, status: "healthy", healthPercent: 100, pciVendor: "1bb1" },
  ],
  volumes: [{ letter: "C:", disk: 2, sizeGb: 893.2, freeGb: 720 }, { letter: "D:", label: "New Volume", disk: 0, sizeGb: 465.7, freeGb: 436.6 }],
  displays: [{ name: "Screen", width: 2560, height: 1440, refreshHz: 144, maxRefreshHz: 144, primary: true }],
  ...over,
});

export interface R { cpu?: number | null; load?: number; gpu?: number | null; gpuLoad?: number; clock?: number; clockMax?: number; sata?: number; optane?: number; nvme?: number; board?: number; aux?: number; auxMin?: number; auxMax?: number; fan1?: number; fan2?: number; game?: string | null; mem?: number; extra?: Sensor[]; drop?: RegExp }
export const snap = (at: number, r: R = {}): Snapshot => {
  const s = (id: string, hw: Sensor["hw"], hwName: string, type: Sensor["type"], name: string, value: number | null, min: number | null = value, max: number | null = value): Sensor => ({ id, hw, hwName, type, name, value, min, max });
  const cpu = r.cpu === undefined ? 45 : r.cpu;
  const C = "Intel Core i7-8700K", G = "NVIDIA GeForce GTX 1080", B = "Nuvoton NCT6797D";
  const list: Sensor[] = [
    s("/intelcpu/0/load/0", "cpu", C, "load", "CPU Total", r.load ?? 8),
    ...[1, 2, 3, 4, 5, 6].flatMap((n) => [s(`/intelcpu/0/temperature/${n}`, "cpu", C, "temperature", `CPU Core #${n}`, cpu), s(`/intelcpu/0/temperature/${n + 6}`, "cpu", C, "temperature", `CPU Core #${n} Distance to TjMax`, cpu == null ? null : 100 - cpu), s(`/intelcpu/0/clock/${n}`, "cpu", C, "clock", `CPU Core #${n}`, r.clock ?? 4300, 800, r.clockMax ?? 4700)]),
    s("/intelcpu/0/temperature/0", "cpu", C, "temperature", "CPU Package", cpu),
    s("/intelcpu/0/temperature/13", "cpu", C, "temperature", "Core Max", cpu),
    s("/gpu-nvidia/0/temperature/0", "gpu", G, "temperature", "GPU Core", r.gpu === undefined ? 40 : r.gpu),
    s("/gpu-nvidia/0/load/0", "gpu", G, "load", "GPU Core", r.gpuLoad ?? 3),
    s("/gpu-nvidia/0/fan/1", "gpu", G, "fan", "GPU Fan 1", 0, 0, 1500),
    s("/ram/load/0", "memory", "Total Memory", "load", "Memory", r.mem ?? 40),
    s("/ssd/0/temperature/0", "storage", "CT500MX500SSD1", "temperature", "Temperature", r.sata ?? 33, 0, 40),
    s("/nvme/1/temperature/0", "storage", "INTEL MEMPEK1J016GAH", "temperature", "Composite Temperature", r.optane ?? 47, 0, 50),
    s("/nvme/1/temperature/10", "storage", "INTEL MEMPEK1J016GAH", "temperature", "Warning Temperature", 80, 0, 80),
    s("/nvme/1/temperature/11", "storage", "INTEL MEMPEK1J016GAH", "temperature", "Critical Temperature", 85, 0, 85),
    s("/nvme/2/temperature/0", "storage", "0X331111900329A0SEA000050000001T00025000", "temperature", "Composite Temperature", r.nvme ?? 41, 0, 60),
    s("/nvme/2/temperature/10", "storage", "0X331111900329A0SEA000050000001T00025000", "temperature", "Warning Temperature", 90, 0, 90),
    s("/nvme/2/temperature/11", "storage", "0X331111900329A0SEA000050000001T00025000", "temperature", "Critical Temperature", 95, 0, 95),
    s("/lpc/nct6797d/0/temperature/0", "board", B, "temperature", "CPU Core", cpu),
    s("/lpc/nct6797d/0/temperature/1", "board", B, "temperature", "Temperature #1", r.board ?? 36, 30, 40),
    s("/lpc/nct6797d/0/temperature/2", "board", B, "temperature", "Temperature #2", r.aux ?? 22, r.auxMin ?? r.aux ?? 22, r.auxMax ?? r.aux ?? 22),
    s("/lpc/nct6797d/0/temperature/3", "board", B, "temperature", "Temperature #3", 127),
    s("/lpc/nct6797d/0/temperature/4", "board", B, "temperature", "Temperature #4", 0),
    s("/lpc/nct6797d/0/temperature/5", "board", B, "temperature", "Temperature #5", -128),
    s("/lpc/nct6797d/0/fan/1", "board", B, "fan", "Fan #1", r.fan1 ?? 900, 0, 1800),
    s("/lpc/nct6797d/0/fan/2", "board", B, "fan", "Fan #2", r.fan2 ?? 700, 0, 1200),
    s("/lpc/nct6797d/0/fan/3", "board", B, "fan", "Fan #3", 0, 0, 0),
    s("/lpc/nct6797d/0/fan/4", "board", B, "fan", "Fan #4", 0, 0, 0),
  ];
  return { at, sensors: [...(r.drop ? list.filter((x) => !r.drop!.test(x.id)) : list), ...(r.extra ?? [])], game: r.game ?? null, elevated: true, driver: { installed: true, version: "2.0" } };
};

export function rig(o: { read?: (t: number) => R; inventory?: (t: number) => Inventory | Promise<Inventory>; link?: Partial<HelperLink>; start?: string; facts?: SystemFacts } = {}) {
  const c = { t: new Date(o.start ?? "2026-12-22T14:00:00").getTime() };
  const calls: string[] = [], logs: string[] = [], notes: unknown[] = [];
  const link: HelperLink = {
    hello: async () => ({ version: "t", elevated: true }),
    inventory: async () => { calls.push("inventory"); return structuredClone(await (o.inventory?.(c.t) ?? inv())); },
    facts: async () => { calls.push("facts"); return structuredClone(o.facts ?? fixtures.atlas.facts); },
    snapshot: async () => { calls.push("snapshot"); return snap(c.t, o.read?.(c.t) ?? {}); },
    apply: async () => { throw new Error("no"); },
    ...o.link,
  };
  const store = new MemoryStore();
  const client = new LocalClient(link, store, null, { tickMs: 1e9, syncEveryMs: 1e9, now: () => c.t, log: (l, m) => logs.push(`${l} ${m}`), notify: (n) => notes.push(n) });
  const seen: PC[] = [];
  const run = async (ms: number, step = 2000, each?: (pc: PC, t: number) => void) => { for (let e = c.t + ms; c.t < e;) { c.t += step; await client.tick(); each?.(client.view(), c.t); } };
  return { client, store, link, c, calls, logs, notes, seen, run };
}
/** How many times a value changed from one tick to the next. */
export const changes = (xs: unknown[]) => xs.filter((x, i) => i && JSON.stringify(x) !== JSON.stringify(xs[i - 1])).length;
