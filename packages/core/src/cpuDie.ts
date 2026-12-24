// The processor drawn as its cores sit: groups that share an L3, inside them the cores with an L2 of their own and the
// clusters that share one, each core with its clock, load and heat now. Where the PC says how its cores are laid out
// (cpu.layout) they're told apart; without that it's one plain group, from the sensors or the count.
import { coreLoad, coresOf, firstThread } from "./sensors";
import { isTable, type FactTable, type Reading, type UnitFacts } from "./index";

export type CoreKind = "P" | "E" | "LP" | "full" | "compact" | "";
export interface DieCore {
  /** "P-core 3", "LP E-core 1", "Core 5". */
  label: string;
  /** What fits in a cell: "P3", "LP1", "5". */
  short: string;
  kind: CoreKind;
  threads?: number;
  /** Its own L2, KB. A shared one is its cluster's. */
  l2Kb?: number;
  /** 1 for the cores the maker rates fastest. */
  rank?: number;
  /** Now: percent busy, MHz, °C. Left out when the chip doesn't say. */
  load?: number;
  mhz?: number;
  temp?: number;
  /** The sensors those came from, by Reading.id. */
  sensors?: { clock?: string; load?: string[]; temp?: string; power?: string };
}
export interface DieCluster { l2Kb: number; cores: DieCore[] }
export interface DieGroup {
  /** "CCD 1" where there are several. */
  name?: string;
  cores: DieCore[];
  clusters: DieCluster[];
  l3Kb?: number;
  /** How much of the L3 is AMD's stacked V-Cache, KB. */
  vCacheKb?: number;
  temp?: number;
}
export interface Die {
  groups: DieGroup[];
  /** Cores with no part in the L3: the LP E-cores of a Core Ultra. */
  apart?: DieGroup;
  /** "8 P-cores, 8 E-cores, 24 threads". */
  says: string;
  /** Any core with a reading. */
  live: boolean;
  busiest?: DieCore;
}

const KINDS: Record<string, { kind: CoreKind; short: string }> = {
  "P-core": { kind: "P", short: "P" }, "E-core": { kind: "E", short: "E" }, "LP E-core": { kind: "LP", short: "LP" },
  "Full core": { kind: "full", short: "" }, "Compact core": { kind: "compact", short: "c" }, Core: { kind: "", short: "" },
};

interface Placed { core: DieCore; first: number | null; l2: number | null; l2Kb?: number; l3: number | null; l3Kb?: number }
const num = (v: unknown) => (typeof v === "number" ? v : undefined);

function placed(t: FactTable): Placed[] {
  const col = Object.fromEntries(t.cols.map((c, i) => [c, i]));
  return t.rows.map((r, i) => {
    const kind = String(r[col.Kind] ?? "Core"), k = KINDS[kind] ?? KINDS.Core, n = num(r[col.Core]) ?? i + 1, on = String(r[col.Threads] ?? "");
    const range = /^(\d+)(?:-(\d+))?$/.exec(on);
    return {
      core: { label: `${kind} ${n}`, short: `${k.short}${n}`, kind: k.kind, ...(range ? { threads: range[2] ? Number(range[2]) - Number(range[1]) + 1 : 1 } : {}), ...(num(r[col["Clock rank"]]) ? { rank: num(r[col["Clock rank"]]) } : {}) },
      first: range ? Number(range[1]) : null, l2: num(r[col["L2 group"]]) ?? null, l2Kb: num(r[col["L2 KB"]]), l3: num(r[col["L3 group"]]) ?? null, l3Kb: num(r[col["L3 KB"]]),
    };
  });
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** V-Cache adds 64 MB to a group of cores that has 32 without it, on every X3D so far. */
const vCache = (name: string, l3Kb?: number) => (/X3D/i.test(name) && l3Kb === 96 * 1024 ? 64 * 1024 : undefined);

export function dieOf(unit: UnitFacts | undefined, readings: readonly Reading[]): Die | null {
  const layout = unit?.facts["cpu.layout"], now = coresOf(readings);
  let all: Placed[];
  if (isTable(layout) && layout.rows.length) all = placed(layout);
  else {
    const n = now.length || num(unit?.facts["cpu.cores"]) || 0;
    all = Array.from({ length: n }, (_, i): Placed => {
      const m = /^([PE])-core (\d+)$/.exec(now[i]?.label ?? "");
      return { core: { label: now[i]?.label ?? `Core ${i + 1}`, short: m ? `${m[1]}${m[2]}` : `${i + 1}`, kind: (m?.[1] ?? "") as CoreKind }, first: null, l2: null, l3: 0 };
    });
  }
  if (!all.length) return null;

  // Which sensor is which core: by its first thread where the sensors' ids say, else by order, each kind on its own.
  const byThread = new Map(now.map((c) => [firstThread(c), c]));
  const exact = all.every((p) => p.first !== null) && byThread.size === now.length && all.every((p) => byThread.has(p.first));
  const small = (p: Placed) => p.core.kind === "E" || p.core.kind === "LP";
  const order = [...all.filter((p) => !small(p)), ...all.filter(small)];
  for (const p of all) {
    const c = exact ? byThread.get(p.first) : now[order.indexOf(p)];
    if (!c) continue;
    const load = coreLoad(c);
    if (load !== null) p.core.load = Math.round(Math.min(100, Math.max(0, load)));
    if (c.clock?.value) p.core.mhz = Math.round(c.clock.value);
    if (c.temp?.value != null) p.core.temp = Math.round(c.temp.value);
    p.core.sensors = { clock: c.clock?.id, load: c.load ? [c.load.id] : c.threads.map((t) => t.id), temp: c.temp?.id, power: c.power?.id };
  }

  const name = unit?.name ?? "";
  const group = (ps: Placed[]): DieGroup => {
    const g: DieGroup = { cores: [], clusters: [] };
    for (const l2 of new Set(ps.map((p) => p.l2))) {
      const on = ps.filter((p) => p.l2 === l2);
      if (l2 !== null && on.length > 1) g.clusters.push({ l2Kb: on[0].l2Kb ?? 0, cores: on.map((p) => p.core) });
      else for (const p of on) g.cores.push({ ...p.core, ...(p.l2Kb ? { l2Kb: p.l2Kb } : {}) });
    }
    const kb = ps[0].l3Kb, stacked = vCache(name, kb);
    return { ...g, ...(kb ? { l3Kb: kb } : {}), ...(stacked ? { vCacheKb: stacked } : {}) };
  };
  const ids = [...new Set(all.map((p) => p.l3))].filter((x): x is number => x !== null).sort((a, b) => a - b);
  const groups = ids.map((i) => group(all.filter((p) => p.l3 === i)));
  if (groups.length > 1) {
    const amd = /AMD/i.test(name), heat = readings.filter((r) => r.part === "cpu" && r.type === "temperature" && /^CCD\d+ /i.test(r.name));
    groups.forEach((g, i) => {
      // A first Ryzen's chiplet has two groups, so they're only called by the chiplet's name when its heat sensors agree on how many there are.
      const ccd = amd && heat.length === groups.length;
      g.name = ccd ? `CCD ${i + 1}` : `Group ${i + 1}`;
      const t = ccd ? heat.find((r) => r.name.startsWith(`CCD${i + 1} `))?.value : undefined;
      if (t != null) g.temp = Math.round(t);
    });
  }
  const none = all.filter((p) => p.l3 === null), apart = none.length ? group(none) : undefined;
  // With no L3 at all, the cores are the whole picture, not a group apart.
  const parts = groups.length ? { groups, ...(apart ? { apart } : {}) } : { groups: [apart!] };
  const drawn = coresIn({ ...parts, says: "", live: false });
  const kinds = [...new Set(all.map((p) => p.core.label.replace(/ \d+$/, "")))];
  const threads = num(unit?.facts["cpu.threads"]);
  const busy = drawn.filter((c) => c.load !== undefined);
  const top = busy.length ? busy.reduce((a, b) => (b.load! > a.load! ? b : a)) : undefined;
  return {
    ...parts,
    says: [...kinds.map((k) => count(all.filter((p) => p.core.label.startsWith(`${k} `)).length, k.length > 6 && k !== "LP E-core" ? k.toLowerCase() : k === "Core" ? "core" : k)), ...(threads ? [count(threads, "thread")] : [])].join(", "),
    live: drawn.some((c) => c.load !== undefined || c.mhz !== undefined || c.temp !== undefined),
    ...(top && top.load! > 0 ? { busiest: top } : {}),
  };
}

/** Every core drawn, in the order they're drawn. */
export const coresIn = (die: Die | null): DieCore[] => (die ? [...die.groups, ...(die.apart ? [die.apart] : [])] : []).flatMap((g) => [...g.cores, ...g.clusters.flatMap((c) => c.cores)]);

/** "256 KB", "2 MB", "1.25 MB". */
export const kbWords = (kb: number) => (kb >= 1024 ? `${Number((kb / 1024).toFixed(2))} MB` : `${kb} KB`);
