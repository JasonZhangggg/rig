// What each graphics card really runs at while it works: its clock at each step of voltage, which is where an undervolt
// starts from. Rig's log leaves clocks and voltages out, so this small table is kept instead, fed with every reading as it
// comes in. It stays in this PC's own store and is never uploaded.

import { isSort } from "./sheet/readings";
import { sameChip } from "./limits";
import type { Sensor, Snapshot } from "./telemetry";

/** Volts are filed in steps this wide, in mV. */
export const VOLT_STEP = 12.5;
/** Load from which a card is working, as Afterburner's guides mean a test under load. */
const WORKING = 90;
/** How long a card has to have worked before the table says anything: 20 minutes, in at least this many readings. */
export const LEARN_MS = 20 * 60_000;
const LEARN_READINGS = 20;
/** Past an hour of work every count is halved, so a new driver, limit or undervolt takes over from what came before. */
const FORGET_MS = 60 * 60_000;
const LATELY_MS = 5 * 60_000;
/** The most one reading counts for. While Rig's window is hidden, as in a game, they come up to a minute apart. */
const MOST_MS = 90_000, FIRST_MS = 1_000;
/** Readings this close, in MHz, at the same voltage for this long: the card held that clock rather than passed it. A reading may come a moment early. */
const STEADY_MHZ = 30, HELD_MS = 1_800;
/** More cards than a PC holds, so a store that went wrong stays small. */
const CARDS = 4;

/** `ms`: how long it worked there. `mhz`: its usual clock there. `top`: the highest it held for two seconds, when it held one. */
export interface VoltStep { mv: number; ms: number; mhz: number; top?: number }
export interface CardVolts {
  /** The card's name as its sensors carry it. */
  card: string;
  /** Lowest voltage first. */
  steps: VoltStep[];
  ms: number;
  readings: number;
  /** How long each reason held its clock while it worked ("Power limit"), for a card whose driver says. */
  held: Record<string, number>;
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** What the store gave back, checked: anything that isn't a table of this shape is left out. */
export function cleanCardVolts(raw: unknown): CardVolts[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, CARDS).flatMap((c: Partial<CardVolts> | null): CardVolts[] => {
    if (!c || typeof c.card !== "string" || !num(c.ms) || !num(c.readings) || !Array.isArray(c.steps)) return [];
    const steps = c.steps.flatMap((s: Partial<VoltStep> | null): VoltStep[] => (s && num(s.mv) && num(s.ms) && num(s.mhz) ? [{ mv: s.mv, ms: s.ms, mhz: s.mhz, ...(num(s.top) ? { top: s.top } : {}) }] : []));
    const held = Object.fromEntries(Object.entries(c.held ?? {}).filter((e): e is [string, number] => num(e[1])));
    return [{ card: c.card, steps, ms: c.ms, readings: c.readings, held }];
  });
}

interface Point { id: string; card: string; mv: number; mhz: number; held?: string }

/** Each dedicated card at work in one reading. Clock, voltage and load come from the same read, or it isn't a pair. */
function working(sensors: readonly Sensor[]): Point[] {
  const cards = new Map<string, Sensor[]>();
  for (const s of sensors) {
    if (s.hw !== "gpu" || isSort("builtin", s.hwName)) continue;
    const id = /^\/[^/]+\/\d+/.exec(s.id)?.[0] ?? s.hwName;
    cards.set(id, [...(cards.get(id) ?? []), s]);
  }
  return [...cards].flatMap(([id, list]): Point[] => {
    const of = (type: Sensor["type"], name: RegExp) => list.find((s) => s.type === type && name.test(s.name));
    const volts = of("voltage", /^GPU Core(?: Voltage)?$/)?.value, mhz = of("clock", /^GPU Core$/)?.value, load = of("load", /^GPU Core$/)?.value;
    const held = of("state", /^PerfCap Reason$/)?.text;
    // A card slowed by heat or a fault runs a lower clock than its voltage gives, which would hide its real curve.
    if (!volts || !mhz || load == null || load < WORKING || volts < 0.5 || volts > 1.5 || mhz < 300 || /idle|temperature|slowed|power brake/i.test(held ?? "")) return [];
    return [{ id, card: list[0].hwName, mv: Math.round((volts * 1000) / VOLT_STEP) * VOLT_STEP, mhz, ...(held ? { held } : {}) }];
  });
}

export class CardVoltKeeper {
  /** `held`: since when each card has stayed at this voltage and near this clock, and the lowest clock in that time. */
  private last = new Map<string, { t: number; mv: number; mhz: number; held: { t: number; mhz: number } }>();
  constructor(public cards: CardVolts[] = []) {}

  /** Adds one reading. True when a card was at work in it. */
  add(s: Pick<Snapshot, "at" | "sensors">): boolean {
    const points = working(s.sensors), before = this.last;
    this.last = new Map(points.map((p) => [p.id, { t: s.at, mv: p.mv, mhz: p.mhz, held: { t: s.at, mhz: p.mhz } }]));
    for (const p of points) {
      const was = before.get(p.id), gap = was ? s.at - was.t : 0;
      if (was && gap <= 0) continue;
      const ms = was ? Math.min(gap, MOST_MS) : FIRST_MS;
      let c = this.cards.find((x) => x.card === p.card);
      if (!c) this.cards = [...this.cards.slice(1 - CARDS), c = { card: p.card, steps: [], ms: 0, readings: 0, held: {} }];
      let step = c.steps.find((x) => x.mv === p.mv);
      if (!step) { c.steps.push(step = { mv: p.mv, ms: 0, mhz: p.mhz }); c.steps.sort((a, b) => a.mv - b.mv); }
      // An average that leans on the last few minutes there, so a clock from before an undervolt fades.
      step.mhz += ((p.mhz - step.mhz) * ms) / Math.min(step.ms + ms, LATELY_MS);
      step.ms += ms;
      if (was && was.mv === p.mv && Math.abs(was.mhz - p.mhz) <= STEADY_MHZ && gap <= MOST_MS) {
        const mhz = Math.min(was.held.mhz, p.mhz);
        if (s.at - was.held.t >= HELD_MS) step.top = Math.max(step.top ?? 0, mhz);
        else this.last.get(p.id)!.held = { t: was.held.t, mhz };
      }
      c.ms += ms;
      c.readings++;
      for (const why of p.held?.split(", ") ?? []) c.held[why] = (c.held[why] ?? 0) + ms;
      if (c.ms > FORGET_MS) forget(c);
    }
    return points.length > 0;
  }
}

function forget(c: CardVolts) {
  c.ms /= 2;
  c.readings = Math.round(c.readings / 2);
  // A step it has hardly been at since is from another setting: gone, with the clock it held there.
  c.steps = c.steps.map((s) => ({ ...s, ms: s.ms / 2 })).filter((s) => s.ms >= FIRST_MS);
  c.held = Object.fromEntries(Object.entries(c.held).map(([k, ms]) => [k, ms / 2]).filter(([, ms]) => (ms as number) >= FIRST_MS));
}

export const voltsOf = (tables: readonly CardVolts[] | undefined, card: string) => tables?.find((c) => sameChip(c.card, card));

/** Minutes of work still to see before the table is worth going by. 0 when it is. */
export function toLearn(c: CardVolts | undefined): number {
  if (!c) return LEARN_MS / 60_000;
  return Math.max(Math.ceil((LEARN_MS - c.ms) / 60_000), c.readings < LEARN_READINGS ? 1 : 0, 0);
}

export interface VoltTry {
  /** Where the card usually works, to the nearest 5 MHz. */
  mhz: number;
  mv: number;
  /** The voltage to hold that clock at first. */
  to: number;
  /** The clock it gives at that voltage today, when it has been seen there. */
  now?: number;
}

/** MSI's guide goes down "by either 25mV or 50mV steps": the smaller one, from what this card runs, never a reviewer's figure. */
export const VOLT_DOWN = 25;

/** Where to start an undervolt on this card. Null until the table has seen enough. */
export function voltTry(c: CardVolts | undefined): VoltTry | null {
  if (!c || toLearn(c) > 0 || !c.steps.length) return null;
  const half = c.steps.reduce((n, s) => n + s.ms, 0) / 2;
  let sum = 0;
  const usual = c.steps.find((s) => (sum += s.ms) >= half)!;
  const mhz = Math.round(usual.mhz / 5) * 5;
  // An undervolt that's in already: a lower voltage it spends real time at, holding that same clock.
  const mv = (c.steps.find((s) => (s.top ?? 0) >= mhz - 5 && s.ms * 5 >= half && s.mv < usual.mv) ?? usual).mv;
  const to = mv - VOLT_DOWN, there = c.steps.find((s) => s.mv === to);
  return { mhz, mv, to, ...(there ? { now: Math.round((there.top ?? there.mhz) / 5) * 5 } : {}) };
}

/** What holds the card's clock most while it works, and for how much of that time. */
export function heldBy(c: CardVolts | undefined): { why: string; share: number } | null {
  if (!c || toLearn(c) > 0) return null;
  const [why, ms] = Object.entries(c.held).sort((a, b) => b[1] - a[1])[0] ?? [];
  return why && ms ? { why, share: Math.min(1, ms / c.ms) } : null;
}
