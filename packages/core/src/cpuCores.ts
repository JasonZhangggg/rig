// The processor's cores one by one, with what each does now, and the boost it allows by how many are busy. Where the PC says
// how its cores are laid out (cpu.layout) they're told apart; without that they come from the sensors or the count.
import { coreKey, coreLoad, coresOf, firstThread, type Core } from "./sensors";
import { isTable, type FactTable, type Reading, type UnitFacts } from "./index";

export interface CoreNow {
  /** "P-core 3", "LP E-core 1", "Core 5". */
  label: string;
  /** "P-core". "Core" where they're all the same. */
  kind: string;
  /** Now: percent busy, MHz, °C, watts. Left out when the chip doesn't say. */
  load?: number;
  mhz?: number;
  temp?: number;
  watts?: number;
}

interface Placed extends CoreNow { first: number | null }
const num = (v: unknown) => (typeof v === "number" ? v : undefined);

function placed(t: FactTable): Placed[] {
  const col = Object.fromEntries(t.cols.map((c, i) => [c, i]));
  return t.rows.map((r, i) => {
    const kind = String(r[col.Kind] ?? "Core"), first = /^\d+/.exec(String(r[col.Threads] ?? ""))?.[0];
    return { label: `${kind} ${num(r[col.Core]) ?? i + 1}`, kind, first: first === undefined ? null : Number(first) };
  });
}

/** Every core in the processor's own order, with its own sensors. */
function coresWith(unit: UnitFacts | undefined, readings: readonly Reading[]): { p: Placed; c?: Core }[] {
  const layout = unit?.facts["cpu.layout"], now = coresOf(readings);
  const all: Placed[] = isTable(layout) && layout.rows.length ? placed(layout)
    : Array.from({ length: now.length || num(unit?.facts["cpu.cores"]) || 0 }, (_, i) => { const label = now[i]?.label ?? `Core ${i + 1}`; return { label, kind: label.replace(/ \d+$/, ""), first: null }; });
  // Which sensor is which core: by its first thread where the sensors' ids say, else by order, each kind on its own.
  const byThread = new Map(now.map((c) => [firstThread(c), c]));
  const exact = all.every((p) => p.first !== null) && byThread.size === now.length && all.every((p) => byThread.has(p.first));
  const small = (p: Placed) => /E-core$/.test(p.kind), order = [...all.filter((p) => !small(p)), ...all.filter(small)];
  return all.map((p) => ({ p, c: exact ? byThread.get(p.first) : now[order.indexOf(p)] }));
}

/** Every core and what it does now. Empty when neither the PC nor its sensors say anything of them. */
export function coresNow(unit: UnitFacts | undefined, readings: readonly Reading[]): CoreNow[] {
  return coresWith(unit, readings).map(({ p, c }) => {
    const load = c ? coreLoad(c) : null;
    return {
      label: p.label, kind: p.kind,
      ...(load !== null ? { load: Math.round(Math.min(100, Math.max(0, load))) } : {}), ...(c?.clock?.value ? { mhz: Math.round(c.clock.value) } : {}),
      ...(c?.temp?.value != null ? { temp: Math.round(c.temp.value) } : {}), ...(c?.power?.value != null ? { watts: c.power.value } : {}),
    };
  });
}

/** The sensors behind each core: its load, or one for each of its threads, its clock and its temperature. */
export interface CoreSensors { label: string; load: Reading[]; clock?: Reading; temp?: Reading }
export const coreSensors = (unit: UnitFacts | undefined, readings: readonly Reading[]): CoreSensors[] =>
  coresWith(unit, readings).flatMap(({ p, c }) => (c ? [{ label: p.label, load: c.load ? [c.load] : c.threads, ...(c.clock ? { clock: c.clock } : {}), ...(c.temp ? { temp: c.temp } : {}) }] : []));

/** What else a processor says of each core, beside its load, clock and temperature. */
const MORE = [
  { name: "Each thread", type: "load", match: /Thread #\d+$/ }, { name: "Multiplier", type: "factor", match: /Core #\d+(?: Multiplier)?$/ }, { name: "Set to", type: "clock", match: /Core #\d+$/ },
  { name: "Effective clock", type: "clock", match: /\(Effective\)$/ }, { name: "Voltage asked for", type: "voltage", match: /Core #\d+(?: VID)?$/ }, { name: "Power", type: "power", match: /Core #\d+/ },
  { name: "Left to its limit", type: "temperature", match: /Distance to TjMax$/ },
] as const satisfies readonly { name: string; type: Reading["type"]; match: RegExp }[];
export interface CoresMore { cols: string[]; rows: { label: string; /** A list for each column: a core with two threads has two loads. */ of: Reading[][] }[]; /** Every sensor it speaks for, by id. */ ids: string[] }
/**
 * The rest of each core's sensors, a column a kind, in the order coreSensors has the cores. The step a core is set to is its
 * multiplier times the bus, and one moment of the clock coreSensors has, so with a multiplier it has no column of its own.
 */
export function coresMore(unit: UnitFacts | undefined, readings: readonly Reading[]): CoresMore {
  const shown = coreSensors(unit, readings), used = new Set(shown.flatMap((c) => [...(c.load.length === 1 ? c.load : []), c.clock, c.temp].map((r) => r?.id)));
  const left = readings.filter((r) => r.part === "cpu" && !used.has(r.id) && !/max |average/i.test(r.name));
  const key = (r: Reading | undefined) => (r ? coreKey(r.name)?.key : undefined);
  const rows = shown.map((c) => {
    const named = key(c.clock ?? c.temp ?? c.load[0]), loads = new Set(c.load.length > 1 ? c.load.map((r) => r.id) : []);
    return { label: c.label, of: MORE.map((m) => left.filter((r) => r.type === m.type && r.value != null && m.match.test(r.name) && (m.type === "load" ? loads.has(r.id) : key(r) === named))) };
  });
  const has = MORE.map((_, i) => rows.some((r) => r.of[i].length)), ids = rows.flatMap((r) => r.of.flatMap((of) => of.map((x) => x.id)));
  const keep = MORE.flatMap((m, i) => (has[i] && !(m.name === "Set to" && has[i - 1] && shown.some((c) => c.clock)) ? [i] : []));
  return { cols: keep.map((i) => MORE[i].name), rows: rows.map((r) => ({ label: r.label, of: keep.map((i) => r.of[i]) })), ids };
}

/** From here a core counts as in use, %. */
const IN_USE = 25;
export const inUse = (c: CoreNow) => (c.load ?? 0) >= IN_USE;
/** How many cores are busy now, 1 at least: something always runs. Undefined where no core says. */
export const coresBusy = (cores: readonly CoreNow[]) => (cores.some((c) => c.load !== undefined) ? Math.max(1, cores.filter(inUse).length) : undefined);

export interface TurboStep { cores: number; times: number; mhz: number }
/** "47x with 1 core, 46x with 2, 45x with 3 to 4" as the most it allows with each number of cores busy. Empty unless every number is there. */
export function turboSteps(text: string | undefined, busMhz: number): TurboStep[] {
  const out: TurboStep[] = [];
  for (const m of (text ?? "").matchAll(/(\d+)x with (\d+)(?: to (\d+))?/g)) for (let n = Number(m[2]); n <= Number(m[3] ?? m[2]); n++) out[n - 1] = { cores: n, times: Number(m[1]), mhz: Number(m[1]) * busMhz };
  return Array.from(out).every(Boolean) ? out : [];
}

/** "256 KB", "2 MB", "1.25 MB". */
export const kbWords = (kb: number) => (kb >= 1024 ? `${Number((kb / 1024).toFixed(2))} MB` : `${kb} KB`);
