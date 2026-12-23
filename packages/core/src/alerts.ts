// Alerts: problems worth telling the person about while they aren't looking.
// Each rule reads the live readings and recent history and says what is wrong
// at this moment. trackAlerts turns those moments into alerts: one starts only
// once its problem has lasted the rule's hold time, stays through a brief
// recovery, and keeps its start time when the same problem comes back soon
// after, so one event is one alert. Pure, so the desktop, the demo and the
// tests agree.
//
// Alert text is written in °C like the PC's findings: a temperature as "72°C"
// and a difference between two as a bare "5°", so tempsInText (alertInUnit)
// can show it in °F with differences scaled but not offset.

import { fullMeans, isRecoveryVolume, spaceText } from "./space";
import { WEAR_CRITICAL, WEAR_LOW } from "./diagnose";
import { cpuLimit, cpuTemp, GPU_HEAT_CAUSE, gpuLimit, gpuTemp, hotterThanAny, limitByDesign, summaryLine } from "./health";
import { cardChip, chipSensorName, gpuLimitKnown, limitText, reached, throttlingHard, tooHotFrom } from "./limits";
import { diskKey, driveName } from "./driveName";
import { tempsInText, type TempUnit } from "./units";
import { machineWord } from "./machineWord";
import { everyStop, explainedAs, isBlueScreen, stopDuring, suddenStops, writtenAt } from "./oneEach";
import type { Finding } from "./diagnose";
import type { PCEvent } from "./recordings";
import { HISTORY_WINDOW_MS, type Alert, type AlertKind, type HistoryPoint, type PC, type Severity } from "./model";
import { findSensor, type Inventory, type Sensor, type Snapshot } from "./telemetry";
import { cpuFanOf } from "./fanRole";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export interface AlertInput {
  inv: Inventory;
  snap: Snapshot | null;
  /** Recorded history covering at least the last USUAL.baselineFrom days, in any order. */
  history: readonly HistoryPoint[];
  now: number;
  /** Ids of alerts that are showing or waiting out their hold, so a rule keeps them on until the reading has clearly recovered. */
  holding: ReadonlySet<string>;
  /** Windows' events, each thing once (oneEach). Missing until they were read. */
  events?: readonly PCEvent[];
  /** What the checks found about failing drives and protection that's off (health.ts troubleNow). */
  trouble?: readonly Finding[];
  /** The processor's load over the last half minute (steady.ts), in percent, so one busy moment doesn't make a resting PC look hard at work. */
  loadLately?: number;
}

/** What a rule finds: an alert without its kind and start time. A rule that can tell from history when the problem began gives since, in milliseconds. */
export type AlertFinding = Omit<Alert, "kind" | "since"> & { since?: number };

export interface AlertRule {
  kind: AlertKind;
  /** What the person turns on or off, in plain words. */
  label: string;
  description: string;
  /** How long a problem has to last before it becomes an alert, so one spike isn't one. */
  holdMs: number;
  check(input: AlertInput): AlertFinding[];
  /** Whether a showing alert is over for good, not only missing from this reading, so it goes at once. */
  over?(id: string, input: AlertInput): boolean;
}

// ----- Rules -----

const round = Math.round;

interface Watched { key: "cpu" | "gpu"; name: string; limit: number; temp: Sensor | undefined; guess?: boolean }

/** The parts with a known safe limit: the processor, and the graphics card when it isn't built into the processor. */
function watched(inv: Inventory, snap: Snapshot | null): Watched[] {
  const out: Watched[] = [{ key: "cpu", name: "Processor", limit: cpuLimit(inv.cpu.name, snap), temp: cpuTemp(snap) }];
  const gpu = inv.gpus.find((g) => !g.integrated);
  if (gpu) out.push({ key: "gpu", name: "Graphics card", limit: gpuLimit(gpu.vendor, gpu.name, inv.machine.kind), temp: gpuTemp(snap, cardChip(inv)), guess: !gpuLimitKnown(gpu.vendor, gpu.name, inv.machine.kind) });
  return out;
}

const tooHot: AlertRule = {
  kind: "too-hot",
  label: "A part stays at its safe limit",
  description: "Processor or graphics card at its limit for 2 minutes.",
  holdMs: 2 * MIN,
  check: ({ inv, snap, holding, loadLately }) => watched(inv, snap).flatMap((p): AlertFinding[] => {
    const id = `too-hot:${p.key}`;
    const t = p.temp?.value;
    // A guessed limit isn't this card's, so an alert waits for a temperature no card like it should reach.
    if (t == null || !reached(t, tooHotFrom(p.limit, p.guess), holding.has(id))) return [];
    // A processor built to run at its limit under load (every laptop's) is only worth an alert once it loses real speed there.
    const slow = p.key === "cpu" ? throttlingHard(snap) : null;
    if (p.key === "cpu" && !slow && limitByDesign(inv, loadLately ?? findSensor(snap, "cpu", "load", /total/i)?.value)) return [];
    const laptop = inv.machine.kind === "laptop";
    const cause = p.key === "gpu"
      ? GPU_HEAT_CAUSE(laptop)
      : laptop ? "Keep the vents clear and use it on a hard, flat surface." : "Check that the cooler's fan spins and the vents aren't blocked.";
    const speed = slow ? ` It's down to ${(slow.now / 1000).toFixed(1)} GHz, from ${(slow.top / 1000).toFixed(1)} GHz.` : "";
    return [{
      id, part: p.key, severity: "bad",
      title: p.guess ? hotterThanAny(t) : `${p.name} is staying at ${limitText(p.limit, p.key)}`,
      detail: p.guess ? `It has been that hot for over 2 minutes. Cards like it usually slow themselves down near ${p.limit}°C to stay safe. ${cause}`
        : `It's at ${round(t)}°C, so it slows itself down to cool off, which is called throttling.${speed} ${cause}`,
      ask: `My ${p.name.toLowerCase()} has been at ${round(t)}°C for a while. What should I do?`,
      covers: [`${p.key}-hot`, `${p.key}-warm`],
      figure: { value: round(t), unit: "°C", at: "now", than: { label: p.guess ? "usual limit" : "limit", value: p.limit } },
    }];
  }),
};

/** A fan reading 0 rpm counts as stopped when its part is within this many °C of its limit, and at least FAN_HOT_MIN. Cards and laptops that rest their fans do it well below this. */
export const FAN_HOT_MARGIN = 20;
export const FAN_HOT_MIN = 65;
export const FAN_HOT_MAX = 80;

/**
 * The fans that cool each watched part: the graphics card's own, and the processor's: the one its name calls the CPU fan,
 * else every board fan (a bare "Fan #1" could be any of them), and every fan on a laptop.
 */
function fansFor(inv: Inventory, snap: Snapshot | null): Record<Watched["key"], Sensor[]> {
  const fans = snap?.sensors.filter((s) => s.type === "fan" && s.value != null) ?? [];
  const named = cpuFanOf(snap);
  const cpu = inv.machine.kind === "laptop" ? fans.filter((s) => s.hw !== "gpu") : named ? [named] : fans.filter((s) => s.hw === "board");
  const chip = cardChip(inv), own = chip && chipSensorName(snap?.sensors, chip);
  return { cpu, gpu: fans.filter((s) => s.hw === "gpu" && (!chip || s.hwName === own)) };
}

const fanStopped: AlertRule = {
  kind: "fan-stopped",
  label: "A fan stops while its part is hot",
  description: "It reads 0 rpm while its part is hot.",
  holdMs: 30_000,
  check: ({ inv, snap, holding }) => {
    const laptop = inv.machine.kind === "laptop";
    const fans = fansFor(inv, snap);
    return watched(inv, snap).flatMap((p): AlertFinding[] => {
      const id = `fan-stopped:${p.key}`;
      const t = p.temp?.value;
      // Max is the fastest the helper has seen this fan spin since it started, so a header with nothing on it never counts.
      const stopped = fans[p.key].find((s) => s.value === 0 && (s.max ?? 0) > 0);
      // Capped at FAN_HOT_MAX: a chip with a high limit (Intel's laptop chips run to 110°C) still needs its fan well before then.
      const hot = Math.min(FAN_HOT_MAX, Math.max(FAN_HOT_MIN, p.limit - FAN_HOT_MARGIN));
      if (t == null || !stopped || !reached(t, hot, holding.has(id))) return [];
      // Boards name most headers by number, and which number the cooler is on varies by board, so only a header named for the CPU is called the processor's.
      const fan = p.key === "gpu" ? "Graphics card fan" : laptop ? "A laptop fan" : /cpu/i.test(stopped.name) || stopped.hw === "cooler" ? "Processor fan" : `A fan on the motherboard (${stopped.name})`;
      const what = p.key === "gpu" ? "card" : "processor";
      const advice = p.key === "gpu" ? "Check that nothing is caught in it and its cable is plugged in."
        : laptop ? "Keep the vents clear. If it stays stopped, the fan may need replacing."
        : fan === "Processor fan" ? "Check that the cooler's fan cable is plugged in and nothing is caught in it."
        : "Check that its cable is plugged in and nothing is caught in it.";
      return [{
        id, part: p.key, severity: "bad",
        title: `${fan} has stopped`,
        detail: `It reads 0 rpm while the ${what} is at ${round(t)}°C. ${advice}`,
        figure: { value: round(t), unit: "°C", at: "now, fan at 0 rpm" },
        ask: `My ${fan.replace(/^A /, "").replace(/ \(.*\)$/, "").toLowerCase()} reads 0 rpm while the ${what} is at ${round(t)}°C. What should I do?`,
      }];
    });
  },
};

/** A drive is nearly full below this share of free space, stays so until it's back above DRIVE_CLEAR, and is critical below DRIVE_CRITICAL. */
export const DRIVE_FULL = 0.1;
export const DRIVE_CLEAR = 0.12;
export const DRIVE_CRITICAL = 0.03;


const driveFull: AlertRule = {
  kind: "drive-full",
  label: "A drive is nearly full",
  description: "Less than a tenth of it is free.",
  holdMs: 0,
  check: ({ inv, holding }) => inv.volumes.flatMap((v): AlertFinding[] => {
    if (v.sizeGb <= 0 || isRecoveryVolume(v)) return [];
    const id = `drive-full:${v.letter}`;
    const free = v.freeGb / v.sizeGb;
    if (free >= (holding.has(id) ? DRIVE_CLEAR : DRIVE_FULL)) return [];
    return [{
      id, part: "ssd", severity: free < DRIVE_CRITICAL ? "bad" : "warn",
      title: `Drive ${v.letter} is nearly full`,
      detail: `${spaceText(v.freeGb)} free of ${spaceText(v.sizeGb)}. ${fullMeans(v.letter)}`,
      ask: `Drive ${v.letter} only has ${spaceText(v.freeGb)} free. What can I safely remove?`,
      covers: [`vol-${v.letter}`],
      figure: { value: round(v.freeGb), unit: "GB", at: `free on ${v.letter}`, than: { label: "of", value: round(v.sizeGb) } },
    }];
  }),
};

/** A drive is wearing out below WEAR_LOW of its life left, as the drive itself reports it, and critical below WEAR_CRITICAL. The PC's findings use the same lines. */
export { WEAR_CRITICAL, WEAR_LOW } from "./diagnose";

const driveWearing: AlertRule = {
  kind: "drive-wearing",
  label: "A drive is wearing out",
  description: "Less than a fifth of its life is left.",
  holdMs: 0,
  check: ({ inv, holding }) => inv.disks.flatMap((d): AlertFinding[] => {
    const id = `drive-wearing:${diskKey(inv.disks, d)}`;
    const h = d.healthPercent;
    if (h == null || h >= (holding.has(id) ? WEAR_LOW + 2 : WEAR_LOW)) return [];
    return [{
      id, part: "ssd", severity: h < WEAR_CRITICAL ? "bad" : "warn",
      title: h < WEAR_CRITICAL ? `${driveName(d)} is nearly worn out` : `${driveName(d)} is wearing out`,
      detail: `It reports ${h}% of its life left. Back up anything important now and plan to replace it.`,
      ask: `My ${driveName(d)} reports ${h}% of its life left. How soon should I replace it?`,
      covers: [`disk-${diskKey(inv.disks, d)}`],
      figure: { value: h, unit: "%", at: "life left" },
    }];
  }),
};

/**
 * How "hotter than usual" compares like with like: the same game, in the last
 * recentDays days against baselineTo to baselineFrom days ago, each with at
 * least minWindows history windows. It starts at `warmer` °C over the usual
 * and ends below `clear`.
 */
export const USUAL = { recentDays: 7, baselineTo: 14, baselineFrom: 30, minWindows: 6, warmer: 5, clear: 3 };

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Windows joined into sessions across gaps of at most one quiet window, oldest first. */
function sessionsOf(points: HistoryPoint[]): HistoryPoint[][] {
  const out: HistoryPoint[][] = [];
  for (const p of [...points].sort((a, b) => a.t - b.t)) {
    const run = out[out.length - 1];
    const last = run?.[run.length - 1];
    if (last && p.t - last.t <= 2 * HISTORY_WINDOW_MS) run.push(p);
    else out.push([p]);
  }
  return out;
}

/** The start of the latest unbroken run of sessions that ran at or above `line`, or of the first such session when the latest one didn't. */
function warmSince(points: HistoryPoint[], read: (p: HistoryPoint) => number, line: number): number {
  const sessions = sessionsOf(points);
  const warm = sessions.map((s) => median(s.map(read)) >= line);
  let i = warm.length - 1;
  if (warm[i]) { while (i > 0 && warm[i - 1]) i--; return sessions[i][0].t; }
  const first = warm.indexOf(true);
  return sessions[first >= 0 ? first : 0][0].t;
}

const hotterThanUsual: AlertRule = {
  kind: "hotter-than-usual",
  label: "Running hotter than usual",
  description: "Warmer in a game than it ran a few weeks ago.",
  holdMs: 0,
  check: ({ inv, history, now, holding }) => watched(inv, null).flatMap((p): AlertFinding[] => {
    const id = `hotter-than-usual:${p.key}`;
    const need = holding.has(id) ? USUAL.clear : USUAL.warmer;
    return usualFor(history, `${p.key}|${need}`, inv, now, () => compareUsual(p, id, need, history, now, inv.machine.kind === "laptop"));
  }),
};

/** How long a "hotter than usual" answer is reused while the history it read hasn't changed. History gains a point every ten minutes. */
export const USUAL_REUSE_MS = 60_000;
interface UsualEntry { inv: Inventory; length: number; last: number | undefined; at: number; found: AlertFinding[] }
const usualCache = new WeakMap<readonly HistoryPoint[], Map<string, UsualEntry>>();

/** The comparison over a month of history runs on every reading, so its answer is kept until the history or the inventory changes, or a minute passes. */
function usualFor(history: readonly HistoryPoint[], key: string, inv: Inventory, now: number, run: () => AlertFinding[]): AlertFinding[] {
  let byKey = usualCache.get(history);
  if (!byKey) usualCache.set(history, (byKey = new Map()));
  const e = byKey.get(key), last = history[history.length - 1]?.t;
  if (e && e.inv === inv && e.length === history.length && e.last === last && now >= e.at && now - e.at < USUAL_REUSE_MS) return e.found;
  const found = run();
  byKey.set(key, { inv, length: history.length, last, at: now, found });
  return found;
}

function compareUsual(p: Watched, id: string, need: number, history: readonly HistoryPoint[], now: number, laptop: boolean): AlertFinding[] {
  const read = (x: HistoryPoint) => x[p.key]!;
  const games = new Map<string, { recent: HistoryPoint[]; before: HistoryPoint[] }>();
  for (const x of history) {
    if (!x.busy || !x.game || x[p.key] == null || x.t > now) continue;
    const age = now - x.t;
    const slot = age < USUAL.recentDays * DAY ? "recent" : age >= USUAL.baselineTo * DAY && age < USUAL.baselineFrom * DAY ? "before" : null;
    if (!slot) continue;
    const g = games.get(x.game) ?? { recent: [], before: [] };
    g[slot].push(x);
    games.set(x.game, g);
  }
  let best: { game: string; lately: number; usual: number; recent: HistoryPoint[] } | null = null;
  for (const [game, g] of games) {
    if (g.recent.length < USUAL.minWindows || g.before.length < USUAL.minWindows) continue;
    const lately = median(g.recent.map(read)), usual = median(g.before.map(read));
    if (lately - usual >= need && (!best || g.recent.length > best.recent.length)) best = { game, lately, usual, recent: g.recent };
  }
  if (!best) return [];
  const lately = round(best.lately), usual = round(best.usual);
  return [{
    id, part: p.key, severity: "warn",
    title: `${p.name} runs hotter than it used to`,
    detail: `In ${best.game} it's been at ${lately}°C lately, up from its usual ${usual}°C. ${laptop ? "Dust in the fans and vents is the usual cause." : "Dust on the filters and fans is the usual cause."}`,
    ask: `My ${p.name.toLowerCase()} runs at ${lately}°C in ${best.game}, up from ${usual}°C a few weeks ago. Why, and what should I do?`,
    since: warmSince(best.recent, read, best.usual + need),
    figure: { value: lately, unit: "°C", at: `in ${best.game}`, than: { label: "usual", value: usual } },
  }];
}

/** A crash or a sudden shutdown is said for this long after the PC is back, so it's there when the person sits down. */
export const STOPPED_FOR_MS = DAY;
/** The same stop read from another of Rig's logs can be written a few minutes off. */
const SAME_STOP_MS = 10 * MIN;
const isStop = (id: string, what: "off" | "crash", at: number) => id.startsWith(`stopped:${what}:`) && Math.abs(Number(id.split(":")[2]) - at) <= SAME_STOP_MS;
/** How far back stops are looked through, in days: one from just inside the day can have been written a while after it. */
const STOPPED_LOOK = (STOPPED_FOR_MS / DAY) * 2;
export const STOPPED_COVERS = { off: ["shutdowns", "shutdowns-hot", "shutdowns-load", "shutdowns-test"], crash: ["crashes"] } as const;

const stopped: AlertRule = {
  kind: "stopped",
  label: "It crashed or turned off by itself",
  description: "Said once, when Rig is back.",
  holdMs: 0,
  // The latest one only: Home's finding counts them all. Not one Windows says the power button ended: it didn't turn off by itself.
  check: ({ inv, events, history, now, holding }) => {
    const list = events ?? [];
    const last = [...suddenStops(list, now, STOPPED_LOOK).filter((e) => stopDuring(e) !== "button"), ...list.filter((e) => isBlueScreen(e) && e.t <= now)].filter((e) => writtenAt(e) <= now && now - writtenAt(e) < STOPPED_FOR_MS).sort((a, b) => writtenAt(b) - writtenAt(a))[0];
    if (!last) return [];
    const what = isBlueScreen(last) ? "crash" : "off", at = writtenAt(last), word = machineWord(inv.machine.kind);
    const held = [...holding].find((id) => isStop(id, what, at));
    const before = history.filter((p) => p.t <= last.t && last.t - p.t <= 30 * MIN).flatMap((p) => [p.cpu, p.gpu]).filter((t): t is number => t != null);
    const heat = before.length ? ` In the half hour before, nothing was over ${Math.max(...before)}°C.` : "";
    return [{
      id: held ?? `stopped:${what}:${at}`, part: "windows", severity: "warn", since: last.t, covers: [...STOPPED_COVERS[what]],
      title: what === "crash" ? "Windows crashed" : `The ${word} turned off by itself`,
      detail: what === "crash" ? `It stopped with a blue screen and started again.${heat}` : `It lost power, or froze until it was switched off.${heat} If you did it or the power went out, you can say so.`,
      ask: what === "crash" ? "Windows crashed with a blue screen. What caused it?" : `My ${word} turned off without shutting down. What could cause that?`,
    }];
  },
  // The person said what it was.
  over: (id, { events, now }) => everyStop(events ?? [], now, STOPPED_LOOK).some((e) => !!explainedAs(e) && isStop(id, "off", writtenAt(e))),
};

/** A finding the checks already made, as an alert that covers it. */
const fromFinding = (id: string, f: Finding): AlertFinding => ({ id: `${id}:${f.id}`, part: f.part ?? "windows", severity: "bad", title: f.title, detail: f.body, covers: [f.id], ...(f.ask ? { ask: f.ask } : {}), ...(f.figure ? { figure: f.figure } : {}) });
const isProtection = (f: Finding) => f.id === "antivirus-off" || f.id === "firewall-off";

const driveFailing: AlertRule = {
  kind: "drive-failing",
  label: "A drive may be failing",
  description: "Windows or the drive itself says so.",
  holdMs: 0,
  check: ({ trouble }) => (trouble ?? []).filter((f) => f.part === "ssd").map((f) => fromFinding("drive-failing", f)),
};

const protection: AlertRule = {
  kind: "protection",
  label: "Virus protection or the firewall is off",
  description: "For a quarter of an hour, so an update of its own isn't one.",
  holdMs: 15 * MIN,
  check: ({ trouble }) => (trouble ?? []).filter(isProtection).map((f) => fromFinding("protection", f)),
};

/** Every alert Rig raises, in the order Settings lists them. */
export const alertRules: readonly AlertRule[] = [stopped, tooHot, fanStopped, hotterThanUsual, driveFull, driveFailing, driveWearing, protection];

// ----- Tracking -----

export interface Track<T> {
  /** When a rule last reported this problem. */
  last: number;
  /** Set while the problem waits out its rule's hold: when this stretch of it began. */
  pending?: number;
  /** Set while the problem shows. */
  alert?: T & { since: string };
  /** When it last stopped showing, and the start time it had, so the same problem back within the cooldown carries on as the same alert. */
  ended?: number;
  endedSince?: string;
}

export type AlertTrack = Track<Omit<Alert, "since">>;

/** What trackAlerts remembers between readings. Plain JSON, so it can be kept on disk. */
export interface AlertState { tracks: Record<string, AlertTrack> }

export const emptyAlertState = (): AlertState => ({ tracks: {} });

export interface AlertTiming {
  /** A showing alert stays this long after its rule stops reporting it, so a brief dip doesn't end it. */
  clearMs: number;
  /** An alert that ended and comes back within this long is the same problem: it keeps its start time and isn't new. */
  cooldownMs: number;
  /** A problem still waiting out its hold may go unreported this long without starting over. None for alerts: a real dip starts them over. */
  missMs?: number;
}

export const alertTiming: AlertTiming = { clearMs: 2 * MIN, cooldownMs: 30 * MIN };

/** A finding with what tracking needs from its rule. */
export type RuleFinding = AlertFinding & Pick<AlertRule, "kind" | "holdMs">;

/** Ids that are showing or waiting out their hold. */
export function holdingIds(state: { tracks: Record<string, Track<unknown>> }): Set<string> {
  return new Set(Object.entries(state.tracks).filter(([, t]) => t.alert || t.pending != null).map(([id]) => id));
}

/** Every rule's findings for one reading. */
export function runRules(input: AlertInput, rules: readonly AlertRule[] = alertRules): RuleFinding[] {
  return rules.flatMap((r) => r.check(input).map((f) => ({ ...f, kind: r.kind, holdMs: r.holdMs })));
}

const severityRank: Record<Severity, number> = { bad: 0, warn: 1, info: 2, ok: 3 };

/** Most severe first, then the newest. */
export function sortAlerts(alerts: readonly Alert[]): Alert[] {
  return [...alerts].sort((a, b) => severityRank[a.severity] - severityRank[b.severity] || b.since.localeCompare(a.since));
}

/** A time this side of now: one kept from before the clock was set back would otherwise hold a problem on until the clock catches up. */
const past = (t: number | undefined, now: number) => (t == null ? undefined : Math.min(t, now));

/**
 * The one way a problem starts and stops showing, for the alerts and for the findings about heat (steady.ts): it shows
 * once it has lasted its hold, stays through a brief recovery, and is the same problem when it's back soon after.
 */
export function track<T extends { id: string }>(before: Record<string, Track<T>>, found: readonly (T & { holdMs: number; since?: number })[], now: number, timing: AlertTiming): Record<string, Track<T>> {
  const tracks: Record<string, Track<T>> = {};
  const reported = new Set(found.map((f) => f.id));
  const held = Object.fromEntries(Object.entries(before).map(([id, t]) => [id, {
    ...t, last: past(t.last, now)!, ...(t.pending != null ? { pending: past(t.pending, now) } : {}), ...(t.ended != null ? { ended: past(t.ended, now) } : {}),
  } as Track<T>]));

  for (const [id, t] of Object.entries(held)) {
    if (reported.has(id)) continue;
    if (t.alert && now - t.last < timing.clearMs) tracks[id] = t;
    else if (t.alert) tracks[id] = { last: t.last, ended: t.last, endedSince: t.alert.since };
    else if (t.pending != null && now - t.last < (timing.missMs ?? 0)) tracks[id] = t;
    else if (t.ended != null && now - t.ended < timing.cooldownMs) tracks[id] = { last: t.last, ended: t.ended, endedSince: t.endedSince };
  }

  for (const { since, holdMs, ...rest } of found) {
    const f = rest as unknown as T;
    let old: Track<T> | undefined = held[f.id];
    // Not seen for a while (the app was closed, the PC slept, or the helper stopped answering): it ended when it was
    // last seen, and one that was still waiting starts its wait again.
    if (old && now - old.last >= timing.clearMs) old = old.alert ? { last: old.last, ended: old.last, endedSince: old.alert.since } : { ...old, pending: undefined };
    if (old?.alert) { tracks[f.id] = { last: now, alert: { ...f, since: old.alert.since } }; continue; }
    const pending = old?.pending ?? now;
    const resumed = old?.ended != null && now - old.ended < timing.cooldownMs ? old.endedSince : undefined;
    if (now - pending >= holdMs) {
      tracks[f.id] = { last: now, alert: { ...f, since: resumed ?? new Date(since ?? pending).toISOString() } };
    } else {
      tracks[f.id] = { last: now, pending, ...(resumed ? { ended: old!.ended, endedSince: resumed } : {}) };
    }
  }
  return tracks;
}

/** Moves the alerts on by one reading's findings. */
export function trackAlerts(state: AlertState, found: readonly RuleFinding[], now: number, timing: AlertTiming = alertTiming): { state: AlertState; alerts: Alert[] } {
  const tracks = track<Omit<Alert, "since">>(state.tracks, found, now, timing);
  return { state: { tracks }, alerts: sortAlerts(Object.values(tracks).flatMap((t) => (t.alert ? [t.alert] : []))) };
}

/** One reading: runs the rules against what's held from before, then tracks the result. */
export function stepAlerts(state: AlertState, input: Omit<AlertInput, "holding">, rules: readonly AlertRule[] = alertRules, timing: AlertTiming = alertTiming) {
  const now = { ...input, holding: holdingIds(state) }, ends = rules.filter((r) => r.over);
  const left = Object.fromEntries(Object.entries(state.tracks).filter(([id]) => !ends.some((r) => r.over!(id, now))));
  return trackAlerts({ tracks: left }, runRules({ ...now, holding: holdingIds({ tracks: left }) }, rules), input.now, timing);
}

// ----- Showing and notifying -----

/** The alerts to show on a device that turned some kinds off, most severe first. */
export function shownAlerts(alerts: readonly Alert[] | undefined, off: readonly AlertKind[] = []): Alert[] {
  return sortAlerts((alerts ?? []).filter((a) => !off.includes(a.kind)));
}

/** Ids of the issues these alerts already cover. */
export function coveredIssues(alerts: readonly Alert[]): Set<string> {
  return new Set(alerts.flatMap((a) => a.covers ?? []));
}

/** The PC view with its alerts on, and a summary that counts them alongside the issues they don't cover. */
export function withAlerts<T extends PC>(pc: T, alerts: readonly Alert[]): T {
  if (!alerts.length) return pc;
  const covered = coveredIssues(alerts);
  const rest = (pc.issues ?? []).filter((i) => !covered.has(i.id));
  return { ...pc, alerts: [...alerts], summary: summaryLine(pc.health, [...rest, ...alerts]) };
}

/**
 * The Health summary for a device that hides some kinds: when the PC's
 * summary is the one withAlerts wrote, it's counted again with only the shown
 * alerts. Any other summary, such as a sensor error, stays as it is.
 */
export function shownSummary(pc: PC, shown: readonly Alert[]): string {
  const all = pc.alerts ?? [];
  if (shown.length === all.length) return pc.summary;
  const counted = (alerts: readonly Alert[]) => {
    const covered = coveredIssues(alerts);
    return summaryLine(pc.health, [...(pc.issues ?? []).filter((i) => !covered.has(i.id)), ...alerts]);
  };
  return pc.summary === counted(all) ? counted(shown) : pc.summary;
}

/** An alert's words with its temperatures in the viewer's unit. */
export function alertInUnit(a: Alert, unit: TempUnit): Alert {
  if (unit === "c") return a;
  return { ...a, title: tempsInText(a.title, unit), detail: tempsInText(a.detail, unit), ...(a.ask ? { ask: tempsInText(a.ask, unit) } : {}) };
}

/** Per alert id: the start time last notified about, and when. */
export type NotifyLog = Record<string, { since: string; at: number }>;

/** At most one notification per alert id this often, even for a new problem. */
export const NOTIFY_COOLDOWN_MS = 6 * HOUR;

/**
 * Which alerts deserve a notification: ones not notified about before, or
 * whose problem started again since, once the id's cooldown has passed. The
 * log comes back updated for every alert passed in, whether or not it gets a
 * notification, so a problem seen while the window was open isn't announced
 * later.
 */
export function alertsToNotify(alerts: readonly Alert[], log: NotifyLog, now: number, cooldownMs = NOTIFY_COOLDOWN_MS): { notify: Alert[]; log: NotifyLog } {
  const showing = new Set(alerts.map((a) => a.id));
  const next: NotifyLog = Object.fromEntries(Object.entries(log).filter(([id, e]) => showing.has(id) || now - e.at < 7 * DAY));
  const notify: Alert[] = [];
  for (const a of alerts) {
    const e = next[a.id];
    if (e?.since === a.since) continue;
    if (!e || now - e.at >= cooldownMs) { notify.push(a); next[a.id] = { since: a.since, at: now }; }
    else next[a.id] = { since: a.since, at: e.at };
  }
  return { notify, log: next };
}
