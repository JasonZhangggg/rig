// The sensors of one part, read the way a hardware monitor lays them out:
// the processor's cores side by side, and the handful of readings worth a
// glance for each part. Built on PC.readings, which carries the names
// LibreHardwareMonitor gives its sensors.

import type { Reading } from "./model";
import type { SensorType, Snapshot } from "./telemetry";

/**
 * A setting a sensor chip reports beside its readings, not a reading: a memory stick's alarm limits and the step its
 * thermometer reads in ("Thermal Sensor High Limit", "Temperature Sensor Resolution"), and an NVMe drive's own lines
 * ("Warning Temperature", "Critical Temperature"). They never move, so they're left out.
 */
export const isSetting = (s: { type: SensorType; name: string }) => s.type === "temperature" && /\b(?:limit|resolution|threshold)\b|^(?:warning|critical) temperature$/i.test(s.name);

/** Outside these no part of a running PC is: a chip that answers with nothing reads 0, and a misread 127 or 255. */
const real = (v: number) => v > 0 && v < 127;

/**
 * A snapshot whose part temperatures can all be true: one that can't is no reading, before anything takes it for today's
 * peak, a drive at 0°C or a part at its limit. The board's inputs keep their own test (boardTemp.ts unplugged), and a
 * distance to a limit really is 0 at the limit.
 */
export function believable(s: Snapshot): Snapshot {
  return { ...s, sensors: s.sensors.map((x) => {
    if (x.type !== "temperature" || x.hw === "board" || /distance/i.test(x.name)) return x;
    const keep = (v: number | null | undefined) => (v != null && real(v) ? v : null);
    const value = keep(x.value), min = keep(x.min), max = keep(x.max);
    return value === x.value && min === x.min && max === x.max ? x : { ...x, value, min, max };
  }) };
}

/**
 * A sensor's name, told apart from a twin on other hardware: Windows' virtual memory reports "Memory", "Memory Used"
 * and "Memory Available" just as the physical memory does, so those read "Virtual Memory", and so on.
 */
export function sensorName(s: { hw: string; hwName: string; name: string }): string {
  if (s.hw === "memory" && /virtual/i.test(s.hwName) && !/virtual/i.test(s.name)) return `Virtual ${s.name}`;
  return s.name;
}

/** One core of the processor: how busy it is (and each of its threads), its clock, temperature and power, where the chip reports them. */
export interface Core {
  /** "P-core 3", "E-core 1" or "Core 3". */
  label: string;
  load: Reading | null;
  threads: Reading[];
  clock: Reading | null;
  temp: Reading | null;
  power: Reading | null;
}

/** "P-Core #3" → ["P-", 3]; the prefix keeps Intel's performance and efficient cores apart, as each is counted from 1. */
export const coreKey = (name: string) => {
  const m = name.match(/(?:^|\s)([PE]-)?Core #(\d+)/i);
  return m ? { key: `${(m[1] ?? "").toUpperCase()}${m[2]}`, kind: (m[1] ?? "").toUpperCase(), n: Number(m[2]) } : null;
};

/** The number at the end of a sensor's id, which counts the processor's cores or threads: "/intelcpu/0/clock/9" is 9. */
const idNumber = (r: Reading | null | undefined) => { const m = r?.id.match(/\/(?:load|clock)\/(\d+)$/); return m ? Number(m[1]) : null; };

/**
 * On Intel's mixed processors the sensor library counts loads straight through ("CPU Core #9") and names clocks and
 * temperatures by kind ("E-Core #1"). Each clock's id has the core's number in the straight count, so the two are put
 * together by it; without ids, the fast cores come first.
 */
function joinMixed(cores: Map<string, Core & { kind: string; n: number }>) {
  const named = [...cores.values()].filter((c) => c.kind), plain = [...cores.values()].filter((c) => !c.kind);
  if (!named.length || plain.length !== named.length || plain.some((c) => c.clock || c.temp)) return;
  const at = (c: Core) => idNumber(c.clock);
  named.sort(named.every((c) => at(c) !== null) ? (a, b) => at(a)! - at(b)! : (a, b) => b.kind.localeCompare(a.kind) || a.n - b.n);
  plain.sort((a, b) => a.n - b.n).forEach((c, i) => {
    named[i].load ??= c.load;
    if (!named[i].threads.length) named[i].threads = c.threads;
    cores.delete(String(c.n));
  });
}

/** The first of the core's threads as Windows counts them, from its load sensors' ids, which are two past it. */
export function firstThread(c: Core): number | null {
  const ns = [c.load, ...c.threads].map(idNumber).filter((n): n is number => n !== null && n >= 2);
  return ns.length ? Math.min(...ns) - 2 : null;
}

/**
 * The processor's cores, in order. Load comes from "CPU Core #n" (or its threads, "CPU Core #n Thread #k",
 * averaged when the core itself isn't reported), clock and temperature from "Core #n", power from "Core #n (SMU)".
 * Empty when the processor reports nothing per core.
 */
export function coresOf(readings: readonly Reading[]): Core[] {
  const cores = new Map<string, Core & { kind: string; n: number }>();
  const at = (name: string) => {
    const k = coreKey(name);
    if (!k) return null;
    let c = cores.get(k.key);
    if (!c) cores.set(k.key, c = { kind: k.kind, n: k.n, label: `${k.kind ? `${k.kind}core` : "Core"} ${k.n}`, load: null, threads: [], clock: null, temp: null, power: null });
    return c;
  };
  // What each core ran at since the last reading, which stands over the step it's set to this moment.
  const ran = new Map<Core, Reading>();
  for (const r of readings) {
    if (r.part !== "cpu" || /max|average|bus/i.test(r.name)) continue;
    const c = at(r.name);
    if (!c) continue;
    if (r.type === "load") (/thread #\d+/i.test(r.name) ? c.threads.push(r) : (c.load = r));
    else if (r.type === "clock" && / Clock$/.test(r.name)) ran.set(c, r);
    else if (r.type === "clock" && !/effective/i.test(r.name)) c.clock ??= r;
    else if (r.type === "temperature") c.temp ??= r;
    else if (r.type === "power") c.power ??= r;
  }
  joinMixed(cores);
  for (const [c, r] of ran) if (r.value != null) c.clock = r;
  const order = (c: { kind: string }) => (c.kind === "P-" ? 0 : c.kind === "E-" ? 1 : 0);
  return [...cores.values()].filter((c) => c.load || c.threads.length || c.clock || c.temp)
    .sort((a, b) => order(a) - order(b) || a.n - b.n)
    .map(({ kind: _k, n: _n, ...c }) => c);
}

/** How busy a core is now: its own reading, else the average of its threads. */
export function coreLoad(c: Core): number | null {
  if (c.load?.value != null) return c.load.value;
  const xs = c.threads.map((t) => t.value).filter((v): v is number => v != null);
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

/** A reading worth a glance: a sensor as it reads, or the highest of several (the hottest core). */
export interface KeyReading { label: string; type: SensorType; value: number; max?: number | null; note?: string }

type Rule = [label: string, type: SensorType, name: RegExp, how?: "max" | "first"];

/** For each part, the readings a hardware monitor's user looks at first, in order. A rule with "max" takes the highest of every match. */
const rules: Record<string, Rule[]> = {
  cpu: [
    ["Package", "temperature", /package|tctl|tdie/i],
    ["Hottest core", "temperature", /^(?:[PE]-)?core #\d+$/i, "max"],
    ["Clock", "clock", /^CPU Clock$/],
    ["Fastest core", "clock", /^(?:[PE]-)?core #\d+$/i, "max"],
    ["Power", "power", /package/i],
    ["Core voltage", "voltage", /^cpu core$|^core \(svi|vcore/i],
  ],
  gpu: [
    ["Core", "temperature", /^gpu core$|^gpu$|edge/i],
    ["Hot spot", "temperature", /hot ?spot|^gpu junction$/i],
    ["Video memory", "temperature", /memory junction|^gpu memory$|vram/i],
    ["Core clock", "clock", /^gpu core$|^gpu$/i],
    ["Power", "power", /package|board|^gpu power$/i],
    ["Fan", "fan", /fan/i, "max"],
    ["Video memory used", "data", /memory used/i],
  ],
  ram: [
    ["In use", "data", /^memory used$/i],
    ["Available", "data", /^memory available$/i],
  ],
  ssd: [
    ["Temperature", "temperature", /./, "max"],
    ["Life used", "level", /percentage used/i],
    ["Reading", "throughput", /read rate/i],
    ["Writing", "throughput", /write rate/i],
    ["Space used", "load", /used space/i],
  ],
  motherboard: [
    ["Processor socket", "temperature", /^cpu$|cpu socket/i],
    ["Power delivery", "temperature", /vrm|mos/i],
    ["Chipset", "temperature", /pch|chipset/i],
    ["12 V rail", "voltage", /^\+?12v?$|\+12/i],
    ["Core voltage", "voltage", /vcore|cpu core/i],
  ],
  fans: [["Fastest", "fan", /./, "max"]],
  battery: [
    ["Charge", "level", /charge level/i],
    ["Draw", "power", /rate/i],
    ["Voltage", "voltage", /voltage/i],
    ["Wear", "level", /degradation/i],
  ],
};
rules.board = rules.motherboard;

/** The few readings to show at the top of a part's page, from what the part actually reports. */
export function keyReadings(part: string, readings: readonly Reading[]): KeyReading[] {
  const mine = readings.filter((r) => r.part === part && r.value != null);
  return (rules[part] ?? []).flatMap(([label, type, name, how]): KeyReading[] => {
    const hits = mine.filter((r) => r.type === type && name.test(r.name));
    if (!hits.length) return [];
    const top = how === "max" ? hits.reduce((a, r) => (r.value! > a.value! ? r : a)) : hits[0];
    return [{ label, type, value: top.value!, max: top.max, note: how === "max" && hits.length > 1 ? top.name : undefined }];
  });
}

/** The kinds of sensor in the order a hardware monitor groups them, each with its heading. */
export const sensorGroups: readonly (readonly [SensorType, string])[] = [
  ["temperature", "Temperatures"], ["load", "Usage"], ["clock", "Speeds"], ["fan", "Fans"], ["power", "Power"],
  ["voltage", "Voltages"], ["current", "Current"], ["throughput", "Transfer"], ["data", "Data"], ["level", "Levels"], ["control", "Fan control"],
  ["state", "What holds it back"], ["factor", "Counts and ratios"], ["flow", "Coolant flow"], ["energy", "Energy"], ["timespan", "Time"], ["frequency", "Frequencies"],
  ["noise", "Noise"], ["humidity", "Humidity"], ["conductivity", "Coolant conductivity"],
];

/** The kinds of sensor a part reports, in sensorGroups order, with how many of each. */
export function sensorKinds(readings: readonly Reading[]): { type: SensorType; title: string; count: number }[] {
  return sensorGroups.map(([type, title]) => ({ type, title, count: readings.filter((r) => r.type === type).length })).filter((g) => g.count > 0);
}

/** Words a search can use for a part or a kind of sensor, besides the sensor's own name. */
const partWords: Record<string, string> = {
  cpu: "processor cpu", gpu: "graphics card gpu video", ram: "memory ram", ssd: "storage drive disk ssd nvme",
  motherboard: "motherboard board mainboard", board: "motherboard board", fans: "fans cooling", battery: "battery",
};
const kindWords: Record<SensorType, string> = {
  temperature: "temperatures temps heat", load: "usage load use busy utilization", clock: "speeds clocks frequency",
  fan: "fans rpm", power: "power watts", voltage: "voltages volts", current: "current amps", throughput: "transfer rates speeds",
  data: "data size", level: "levels life wear health", control: "fan control duty",
  state: "limits throttling perfcap reason", energy: "energy capacity", flow: "coolant flow water", humidity: "humidity", noise: "noise",
  frequency: "frequency", factor: "counts ratios multiplier", timespan: "time", conductivity: "conductivity coolant",
};

const isNum = (w: string) => /^\d+$/.test(w);
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/**
 * The readings a search like "core 3", "hot spot" or "gpu usage" finds: every word starts a word of the sensor's name,
 * its part or its kind. A number has to match whole, right after the word before it, so "core 3" finds Core #3 and its
 * threads but not Core #13, nor Core #1's third thread.
 */
export function findReadings<T extends Pick<Reading, "name" | "part" | "type">>(readings: readonly T[], query: string): T[] {
  const q = words(query);
  if (!q.length) return [];
  const ok = (w: string, t: string | undefined) => t != null && (isNum(w) ? t === w : t.startsWith(w));
  return readings.filter((r) => {
    const name = words(r.name);
    const about = [...words(partWords[r.part] ?? r.part), ...words(kindWords[r.type] ?? r.type)];
    return q.every((w, i) => isNum(w) && i > 0
      ? name.some((t, j) => ok(w, t) && ok(q[i - 1], name[j - 1]))
      : name.some((t) => ok(w, t)) || about.some((t) => ok(w, t)));
  });
}
