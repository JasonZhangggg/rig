// The settings a person can move on the Tuning tab, and how far each may go. The limits are here and not on the page: a
// tool holds only values that are inside them, and every way of moving one (a drag, a key, a button) goes through these
// functions. What comes out is what to type, so the page, the copied text and the card for a phone say the same.
import { mhzDigits } from "../units";
import { VOLT_DOWN } from "../cardVolts";
import type { Heat } from "./log";
import type { AdviceChange, NonEmpty, Setting } from "./model";
import type { CurvePoint, Wish } from "./fanCurve";
import { inWords, tick, type Timings } from "./timings";

// ----- What each tool holds -----

export interface MemorySpeed { mts: number; /** As sold or counted at this speed, then a step tighter each. Every one is inside the stick's own limits. */ steps: NonEmpty<Timings> }
export interface MemoryTool {
  kind: "memory";
  now: Timings;
  /** What it runs without a profile. */
  plain?: Timings;
  speeds: NonEmpty<MemorySpeed>;
  start: MemoryAt;
  /** The road to the processor, in bits. */
  bits?: number;
  menus: { speed?: string; timings?: string; profile?: string };
}
export interface MemoryAt { kind: "memory"; mts: number; step: number }

export interface CurveLimits {
  /** The lowest duty this fan was seen turning at. */
  floor: number;
  /** The hottest the last point may sit, °C: just under where the part slows itself down. */
  full: number;
}
/** One log reading of a fan: °C, duty in %, rpm. */
export type FanDot = [temp: number, duty: number, rpm: number];
export interface CurveTool {
  kind: "curve";
  heat: Heat;
  card: boolean;
  fans: NonEmpty<{ name: string; dots: FanDot[] }>;
  /** Where it sits in games, °C, and the duty it ran at there. */
  games: [low: number, high: number];
  held: number;
  peak: number;
  /** Where the part slows itself down, °C. */
  slows: number;
  limits: CurveLimits;
  curves: Record<Wish, NonEmpty<CurvePoint>>;
  start: Wish;
  /** Why it may not run quieter. */
  notQuieter?: string;
  where: string;
}
export interface CurveAt { kind: "curve"; points: NonEmpty<CurvePoint> }

/** Speed kept at a share of the usual power, both in %. Someone's measurement on another card. */
export interface KeptAt { of: string; points: [share: number, kept: number][] }
export interface PowerTool {
  kind: "power";
  unit: "W" | "%";
  min: number; max: number; now: number;
  /** What the card comes with. The slider in the driver's own app counts from it. */
  usual: number;
  start: number;
  /** How often games drew each 5 W from `from` up. */
  seen?: { from: number; counts: number[] };
  kept?: KeptAt;
  where: string;
}
export interface PowerAt { kind: "power"; to: number }

export interface VoltsTool {
  kind: "volts";
  /** What the card ran at under load: mV, MHz and how long. */
  steps: { mv: number; mhz: number; ms: number }[];
  mhz: number; mv: number;
  /** Voltages to hold that clock at, the one to start with first. */
  stops: NonEmpty<number>;
  where: string;
}
export interface VoltsAt { kind: "volts"; to: number }

/** Which heat the case fans answer: their duty beside each part's heat. Nothing on it moves but the view. */
export interface FollowTool { kind: "follow"; cpu: [temp: number, duty: number][]; gpu: [temp: number, duty: number][]; watts: { cpu: number; gpu: number } }

export type Tool = MemoryTool | CurveTool | PowerTool | VoltsTool | FollowTool;
/** What a tool is set to on the page. */
export type ToolAt = MemoryAt | CurveAt | PowerAt | VoltsAt;

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

// ----- Moving them -----

export const POWER_STEP = 5;
/** Two points closer than this can't be told apart in any fan menu, °C. */
const APART = 2;
/** The coolest a point may sit, °C: under it no part rests. */
export const COOLEST = 25;

export function startOf(tool: Tool): ToolAt | undefined {
  switch (tool.kind) {
    case "memory": return tool.start;
    case "curve": return { kind: "curve", points: tool.curves[tool.start] };
    case "power": return { kind: "power", to: tool.start };
    case "volts": return { kind: "volts", to: tool.stops[0] };
    case "follow": return undefined;
  }
}

/** A speed and a tightness the kit may be asked for: the nearest there is. */
export function memoryAt(tool: MemoryTool, mts: number, step: number): MemoryAt {
  const s = tool.speeds.reduce((a, b) => (Math.abs(b.mts - mts) < Math.abs(a.mts - mts) ? b : a));
  return { kind: "memory", mts: s.mts, step: clamp(Math.round(step), 0, s.steps.length - 1) };
}
export const timingsAt = (tool: MemoryTool, at: MemoryAt): Timings => { const a = memoryAt(tool, at.mts, at.step); return tool.speeds.find((s) => s.mts === a.mts)!.steps[a.step]; };

export const powerAt = (tool: PowerTool, to: number): PowerAt => ({ kind: "power", to: clamp(Math.round(to / (tool.unit === "W" ? POWER_STEP : 1)) * (tool.unit === "W" ? POWER_STEP : 1), tool.min, tool.max) });

export const voltsAt = (tool: VoltsTool, to: number): VoltsAt => ({ kind: "volts", to: tool.stops.reduce((a, b) => (Math.abs(b - to) < Math.abs(a - to) ? b : a)) });

/**
 * One point of a fan curve moved, as far as it may go: never under the lowest duty the fan was seen turning at, never
 * under the point before it or over the one after it, and the last one stays at 100%, by the time the part slows down.
 */
export function movePoint(points: NonEmpty<CurvePoint>, i: number, to: CurvePoint, { floor, full }: CurveLimits): NonEmpty<CurvePoint> {
  const last = points.length - 1, before = points[i - 1], after = points[i + 1];
  if (!points[i]) return points;
  // Room for the points still to come, each APART from the next.
  const hottest = after ? after.temp - APART : full, coolest = before ? before.temp + APART : COOLEST;
  const temp = clamp(Math.round(to.temp), Math.min(coolest, hottest), hottest);
  const duty = i === last ? 100 : clamp(Math.round(to.duty), Math.max(floor, before?.duty ?? 0), after?.duty ?? 100);
  if (temp === points[i].temp && duty === points[i].duty) return points;
  return points.map((p, k) => (k === i ? { temp, duty } : p)) as NonEmpty<CurvePoint>;
}

/**
 * What was kept from another day, brought inside what the tool allows now: the log may have found a higher floor since, or
 * another card has another range. Undefined when it's of another kind of setting, so the tool starts where Rig would.
 */
export function fitAt(tool: Tool, at: ToolAt | undefined): ToolAt | undefined {
  if (!at || !isAt(at)) return undefined;
  if (tool.kind === "memory" && at.kind === "memory") return memoryAt(tool, at.mts, at.step);
  if (tool.kind === "power" && at.kind === "power") return powerAt(tool, at.to);
  if (tool.kind === "volts" && at.kind === "volts") return voltsAt(tool, at.to);
  if (tool.kind !== "curve" || at.kind !== "curve") return undefined;
  const { floor, full } = tool.limits, last = at.points.length - 1;
  let least = floor, coolest = COOLEST;
  const points = at.points.map((p, i) => {
    const temp = clamp(Math.round(p.temp), coolest, full - (last - i) * APART), duty = i === last ? 100 : clamp(Math.round(p.duty), least, 100);
    [least, coolest] = [duty, temp + APART];
    return { temp, duty };
  }) as NonEmpty<CurvePoint>;
  return points.every((p, i) => p.temp > (points[i - 1]?.temp ?? 0)) ? { kind: "curve", points } : undefined;
}
const real = (...ns: unknown[]) => ns.every((n) => typeof n === "number" && Number.isFinite(n));
/** Whether something read back from the store is a place on a tool at all. */
export function isAt(at: unknown): at is ToolAt {
  const a = (at ?? {}) as { kind?: string; mts?: unknown; step?: unknown; to?: unknown; points?: (Partial<CurvePoint> | null)[] };
  return a.kind === "memory" ? real(a.mts, a.step) : a.kind === "power" || a.kind === "volts" ? real(a.to) : a.kind === "curve" && Array.isArray(a.points) && a.points.length > 0 && a.points.every((p) => !!p && real(p.temp, p.duty));
}

/** The duty a curve gives at a heat. */
export function dutyOn(points: readonly CurvePoint[], temp: number): number {
  const k = points.findIndex((p) => p.temp >= temp);
  if (k < 0) return points[points.length - 1].duty;
  if (k === 0) return points[0].duty;
  const a = points[k - 1], b = points[k];
  return a.duty + ((b.duty - a.duty) * (temp - a.temp)) / (b.temp - a.temp || 1);
}

/** The duty the fan runs at now at each heat the log has often enough, coolest first. */
export function nowLine(dots: readonly FanDot[]): CurvePoint[] {
  const at = new Map<number, number[]>();
  for (const [t, d] of dots) { const k = Math.round(t / 2) * 2; at.set(k, [...(at.get(k) ?? []), d]); }
  return [...at].sort((a, b) => a[0] - b[0]).map(([temp, ds]) => ({ temp, duty: [...ds].sort((a, b) => a - b)[Math.floor(ds.length / 2)] }));
}

/** The speed that goes with a duty, between two the fan was seen at. Undefined past what it was ever seen at. */
export function rpmFor(dots: readonly FanDot[], duty: number): number | undefined {
  const seen = new Map<number, number[]>();
  for (const [, d, rpm] of dots) if (rpm > 0) seen.set(d, [...(seen.get(d) ?? []), rpm]);
  const line = [...seen].sort((a, b) => a[0] - b[0]).map(([d, r]): [number, number] => [d, [...r].sort((a, b) => a - b)[Math.floor(r.length / 2)]]);
  const k = line.findIndex(([d]) => d >= duty);
  if (k < 0 || !line.length) return undefined;
  if (line[k][0] === duty) return line[k][1];
  if (k === 0) return undefined;
  const [a, ra] = line[k - 1], [b, rb] = line[k];
  return Math.round(ra + ((rb - ra) * (duty - a)) / (b - a));
}

/** Speed kept at this power by someone else's test: a figure where they measured, a range between two of theirs, and nothing outside. */
export function keptAt(tool: PowerTool, to: number): string | undefined {
  const pts = tool.kept?.points, share = (to / tool.usual) * 100;
  if (!pts || share < pts[0][0] - 0.5 || share > pts[pts.length - 1][0] + 0.5) return undefined;
  const hit = pts.find(([s]) => Math.abs(s - share) <= 0.5);
  if (hit) return `${hit[1]}%`;
  const k = pts.findIndex(([s]) => s > share);
  return `${pts[k - 1][1]} to ${pts[k][1]}%`;
}
/** How much of the time in games the card would want more than this, in %. */
export function heldShare(tool: PowerTool, to: number): number | undefined {
  if (!tool.seen) return undefined;
  const all = tool.seen.counts.reduce((a, b) => a + b, 0), over = tool.seen.counts.reduce((n, c, i) => (tool.seen!.from + i * POWER_STEP >= to ? n + c : n), 0);
  return all ? Math.round((over / all) * 100) : undefined;
}

// ----- What to type -----

/** One line to type. `on`: it differs from what's set now, or Rig can't see what is. */
export interface Typed extends Setting { on: boolean }

const mhz = (n: number) => `${mhzDigits(n)} MHz`;
export const powerShare = (tool: PowerTool, to: number) => Math.round((to / tool.usual) * 100);
export const signed = (n: number) => `${n > 0 ? "+" : ""}${n}%`;

function memoryLines(tool: MemoryTool, at: MemoryAt): Typed[] {
  const t = timingsAt(tool, at), now = tool.now, { speed, timings, profile } = tool.menus;
  // The profile itself is one switch: its timings come with it.
  if (tool.plain && now === tool.plain) return [{ what: "Memory speed", now: `${now.mts} MT/s`, to: t.name === now.name ? `${t.mts} MT/s` : `${t.name}, ${t.mts} MT/s`, ...(profile ? { where: profile } : {}), on: t.mts !== now.mts }];
  const line = (what: string, was: number | undefined, to: number | undefined): Typed[] => (to === undefined ? [] : [{ what, ...(was === undefined ? {} : { now: String(was) }), to: String(to), ...(timings ? { where: timings } : {}), on: was !== to }]);
  return [
    { what: "Memory speed", now: String(now.mts), to: String(t.mts), ...(speed ? { where: speed } : {}), on: t.mts !== now.mts },
    ...line("tCL", now.cl, t.cl), ...line("tRCD", now.rcd, t.rcd), ...line("tRP", now.rp, t.rp), ...line("tRAS", now.ras, t.ras), ...line("tRC", now.rc, t.rc), ...line("tRFC", now.rfc, t.rfc),
    ...(now.volts ? [{ what: "Voltage", now: `${now.volts.toFixed(2)} V`, to: `${now.volts.toFixed(2)} V`, on: false }] : []),
  ];
}
function curveLines(tool: CurveTool, at: CurveAt): Typed[] {
  const now = nowLine(tool.fans[0].dots), top = now[now.length - 1]?.temp ?? 0;
  return at.points.map((p, i): Typed => {
    // Past the hottest it was seen at, nobody knows what the fan would do now.
    const was = now.length && p.temp <= top + 1 ? Math.round(dutyOn(now, p.temp)) : undefined;
    return { what: `Point ${i + 1}`, ...(was === undefined ? {} : { now: `${was}%` }), to: `${p.temp}°C ${p.duty}%`, where: tool.where, on: was === undefined || Math.abs(was - p.duty) > 2 };
  });
}

/** Everything to type for this advice with its tool set to `at`: always the values on screen, never the ones Rig started from. */
export function typedFor(a: Pick<AdviceChange, "set" | "tool">, at?: ToolAt): Typed[] {
  const t = a.tool;
  if (t?.kind === "memory" && at?.kind === "memory") return memoryLines(t, at);
  if (t?.kind === "curve" && at?.kind === "curve") return curveLines(t, at);
  if (t?.kind === "power" && at?.kind === "power") return t.unit === "%"
    ? [{ what: "Power limit", now: signed(t.now), to: signed(at.to), where: t.where, on: at.to !== t.now }]
    : [{ what: "Power limit", now: `${powerShare(t, t.now)}%`, to: `${powerShare(t, at.to)}%`, where: t.where, on: at.to !== t.now }, { what: "In watts", now: `${t.now} W`, to: `${at.to} W`, on: at.to !== t.now }];
  if (t?.kind === "volts" && at?.kind === "volts") {
    const was = t.steps.find((s) => s.mv === at.to);
    return [{ what: "Dot at", to: `${at.to} mV`, where: t.where, on: true }, { what: "Drag it up to", ...(was ? { now: mhz(Math.round(was.mhz / 5) * 5) } : {}), to: mhz(t.mhz), where: t.where, on: true }, { what: "Dots to its right", to: "Flat", where: t.where, on: true }];
  }
  return a.set.map((s) => ({ ...s, on: s.now !== s.to && !/no change$/.test(s.to) }));
}

/** Now and the try in a few characters, for a list: "15-17-17-35" and "15-16-16-35". */
export function gistOf(a: Pick<AdviceChange, "set" | "tool">): { now?: string; to: string } {
  const [first, second] = a.set, t = a.tool;
  if (t?.kind === "curve") {
    const start = t.curves[t.start], end = start[start.length - 1], now = nowLine(t.fans[0].dots), hot = now[now.length - 1];
    if (t.start !== "same") return { now: `${t.held}%`, to: `${Math.round(dutyOn(start, t.games[1]))}% in games` };
    return { ...(hot ? { now: `${hot.duty}%` } : {}), to: `${end.duty}% at ${end.temp}°C` };
  }
  if (t?.kind === "volts") return { now: `${t.mv} mV`, to: `${t.stops[0]} mV` };
  if (first.now) return { now: first.now, to: first.to };
  return { to: second && second.to.length < 12 ? `${first.what} ${first.to}, ${second.to}` : `${first.what}: ${first.to}` };
}

/** The steps to set it, without the backup, which has a step of its own. With a tool, they name the values on screen. */
export function settingSteps(a: Pick<AdviceChange, "steps" | "tool">, at?: ToolAt): string[] {
  const t = a.tool, own = a.steps.filter((s) => !/^Back up your files/.test(s));
  if (t?.kind === "memory" && at?.kind === "memory" && !(t.plain && t.now === t.plain)) {
    const both = at.mts !== t.now.mts;
    return ["Type the values above.", `Leave everything else ${both ? "on Auto" : "as it is"}.`, ...own.filter((s) => !/\d/.test(s))];
  }
  if (t?.kind === "power" && at?.kind === "power") return own.map((s) => (/^Set Power Limit to/.test(s) ? `Set Power Limit to ${t.unit === "%" ? signed(at.to) : `${powerShare(t, at.to)}%`}.` : s));
  if (t?.kind === "volts" && at?.kind === "volts") return [`Ctrl+F, then Shift-drag the ${at.to} mV dot up to ${mhz(t.mhz)}.`, ...own.slice(1, 3), ...(at.to > t.stops[t.stops.length - 1] ? [`Steady for a week? Try ${VOLT_DOWN} mV lower.`] : [])];
  return own;
}

/** One line on where the tool stands: what's wise about it, or what isn't. `look`: worth thinking twice. `start`: where Rig would begin. */
export function standsAt(a: Pick<AdviceChange, "tool">, at?: ToolAt): { say: string; start?: true; look?: true } | null {
  const t = a.tool;
  if (t?.kind === "memory" && at?.kind === "memory") {
    const { mts, step } = memoryAt(t, at.mts, at.step), speeds = t.speeds.map((s) => s.mts), up = speeds.indexOf(mts) - speeds.indexOf(t.now.mts), from = t.start;
    if (mts === t.now.mts && !step) return { say: "What you run now" };
    if (mts === from.mts && step === from.step) return { say: "Start here", start: true };
    if (up > 1) return { say: `Skips a step. Try ${speeds[speeds.indexOf(t.now.mts) + 1]} first`, look: true };
    if (up === 1 && step) return { say: `Two changes at once. Test ${mts} first`, look: true };
    if (up < 0) return { say: "Slower, easier to run" };
    return step > 1 ? { say: `After ${step - 1} tighter passes the test` } : { say: "Start here", start: true };
  }
  if (t?.kind === "curve" && at?.kind === "curve") {
    const wish = wishAt(t, at);
    return !wish ? { say: "Your own curve" } : wish === t.start ? { say: "Start here", start: true } : { say: wish === "quieter" ? "Quieter, a little warmer" : wish === "cooler" ? "Cooler, a little louder" : "Same sound in games" };
  }
  if (t?.kind === "power" && at?.kind === "power") {
    if (at.to === t.now) return { say: "What it's set to now" };
    if (at.to === t.start) return { say: "Start here", start: true };
    if (at.to > t.usual) return { say: "Warmer and louder", look: true };
    return t.unit === "W" && powerShare(t, at.to) < 70 ? { say: "You'd notice this", look: true } : { say: "Inside the card's own range" };
  }
  if (t?.kind === "volts" && at?.kind === "volts") return at.to === t.stops[0] ? { say: "Start here", start: true } : { say: `After ${t.stops[0]} holds for a week` };
  return null;
}
/** Which of the ready curves it stands on, or null for the person's own. */
export const wishAt = (tool: CurveTool, at: CurveAt): Wish | null => (Object.keys(tool.curves) as Wish[]).find((w) => JSON.stringify(tool.curves[w]) === JSON.stringify(at.points)) ?? null;

// ----- The same setting on one line, from the least to the most -----

/** How far a setting goes, on a line: where it is now, where to try it, and where it may stop. */
export interface Dial { from: number; to: number; now: number; start: number; stops: number[]; ends: [string, string]; /** Nobody knows how far it goes. */ open?: true }

const firstNs = (t: Timings) => (t.rp + t.rcd + t.cl) * tick(t.mts);
const memoryDialIsSpeed = (t: MemoryTool) => t.start.mts !== t.now.mts;
/** The steps at today's speed that bring the first data sooner. Holding a row open for less doesn't. */
const steps = (tool: MemoryTool) => (tool.speeds.find((s) => s.mts === tool.now.mts)?.steps ?? tool.speeds[0].steps).filter((t, i, all) => !i || firstNs(t) < firstNs(all[i - 1]));
const power = (t: PowerTool) => { const by = t.unit === "W" ? POWER_STEP : 1, first = Math.ceil(t.min / by) * by; return [...new Set([t.min, ...Array.from({ length: Math.floor((t.max - first) / by) + 1 }, (_, i) => first + i * by), t.max])]; };
const curveStops = (t: CurveTool) => (["quieter", "same", "cooler"] as const).filter((w) => w !== "quieter" || !t.notQuieter).map((w) => ({ wish: w, duty: Math.round(dutyOn(t.curves[w], t.games[1])) }));

export function dialOf(tool: Tool | undefined): Dial | null {
  switch (tool?.kind) {
    case "memory": {
      if (memoryDialIsSpeed(tool)) { const s = tool.speeds.map((x) => x.mts), from = Math.min(s[0], tool.plain?.mts ?? s[0]); return { from, to: s[s.length - 1], now: tool.now.mts, start: tool.start.mts, stops: s, ends: [String(from), String(s[s.length - 1])] }; }
      const at = steps(tool).map(firstNs), slow = tool.plain ? firstNs(tool.plain) : at[0] * 1.2, best = at[at.length - 1];
      return { from: slow, to: best - (at[0] - best) * 2, now: at[0], start: at[tool.start.step] ?? at[0], stops: at, ends: [tool.plain ? "No XMP" : "Slow", "Nobody knows"], open: true };
    }
    case "power": return { from: tool.min, to: tool.max, now: tool.now, start: tool.start, stops: power(tool), ends: tool.unit === "W" ? [`${tool.min} W`, `${tool.max} W`] : [signed(tool.min), signed(tool.max)] };
    case "curve": return { from: tool.limits.floor, to: 100, now: tool.held, start: Math.round(dutyOn(tool.curves[tool.start], tool.games[1])), stops: curveStops(tool).map((c) => c.duty), ends: ["Quiet", "Cool"] };
    case "volts": { const low = tool.stops[tool.stops.length - 1]; return { from: tool.mv + 2 * VOLT_DOWN, to: low - 2 * VOLT_DOWN, now: tool.mv, start: tool.stops[0], stops: [tool.mv, ...tool.stops], ends: [`${tool.mv + 2 * VOLT_DOWN} mV`, "Nobody knows"], open: true }; }
    default: return null;
  }
}
/** The tool as it stands with its dial on `v`. */
export function dialTo(tool: Tool, v: number): ToolAt | undefined {
  const near = <T>(xs: readonly T[], of: (x: T) => number) => xs.reduce((a, b) => (Math.abs(of(b) - v) < Math.abs(of(a) - v) ? b : a));
  switch (tool.kind) {
    case "memory": return memoryDialIsSpeed(tool) ? memoryAt(tool, v, 0) : memoryAt(tool, tool.now.mts, steps(tool).indexOf(near(steps(tool), firstNs)));
    case "power": return powerAt(tool, v);
    case "curve": return { kind: "curve", points: tool.curves[near(curveStops(tool), (c) => c.duty).wish] };
    case "volts": return voltsAt(tool, v);
    case "follow": return undefined;
  }
}
/** What a dial comes to at `v`: a figure, and 2 to 5 words on it. */
export function dialSays(tool: Tool, v: number): [figure: string, words: string] {
  switch (tool.kind) {
    case "memory": {
      const at = dialTo(tool, v) as MemoryAt, t = timingsAt(tool, at);
      if (memoryDialIsSpeed(tool)) return [`DDR${t.ddr}-${t.mts}`, t.mts === tool.now.mts ? "now" : `${t.mts > tool.now.mts ? "+" : "-"}${Math.abs(Math.round((t.mts / tool.now.mts - 1) * 100))}% bandwidth`];
      return [inWords(t), at.step === 0 ? `now, ${firstNs(t).toFixed(1)} ns` : `${firstNs(t).toFixed(1)} ns, ${at.step === tool.start.step ? "try first" : `after ${at.step - 1}`}`];
    }
    case "power": {
      const kept = tool.unit === "W" ? keptAt(tool, v) : undefined, less = tool.now - v;
      if (tool.unit === "%") return [signed(v), v === tool.now ? "now" : v < tool.now ? "less heat" : "more heat"];
      return [`${v} W`, !less ? "now" : less > 0 ? `${less} W less heat${kept ? `, ${kept} speed` : ""}` : `${-less} W more heat`];
    }
    case "curve": { const c = curveStops(tool).reduce((a, b) => (Math.abs(b.duty - v) < Math.abs(a.duty - v) ? b : a)); return [`${c.duty}% in games`, `100% by ${tool.curves[c.wish][tool.curves[c.wish].length - 1].temp}°C`]; }
    case "volts": { const mv = Math.abs(v - tool.mv) < 1 ? tool.mv : voltsAt(tool, v).to; return [`${mv} mV`, mv === tool.mv ? "now" : mv === tool.stops[0] ? "try first" : `after ${tool.stops[0]}`]; }
    case "follow": return ["", ""];
  }
}
