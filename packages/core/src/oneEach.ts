// One row per thing that happened. Windows writes one sudden stop up to three times when it next starts (Kernel-Power 41,
// EventLog 6008 and, after a blue screen, its report), Rig's background recorder writes the same stop once more, and a
// .NET app that crashes is written twice. Every count, list, finding and chart takes its events from here, so one
// shutdown is one shutdown on every page. The events folded into a row stay on it as `also`.

import { RIG_EVENT, appOf, type PCEvent } from "./recordings";

const MIN = 60_000, HOUR = 60 * MIN;
/** Windows writes everything about the last stop within this long of starting. */
const BOOT_WRITES_MS = 10 * MIN;
/** How long after a stop Windows may start again, when the recorder didn't say when it did. */
const OFF_MAX_MS = 24 * HOUR;
/** Rig's own word on a sleep or a wake and Windows' event for it land this close together. */
const SAME_SLEEP_MS = 2 * MIN;
const SAME_CRASH_MS = MIN;

const isRig = (e: PCEvent) => /^rig recorder$/i.test(e.source);
/** Rig's recorder found, at its next start, that the PC had stopped without shutting down. */
export const isUnclean = (e: PCEvent) => isRig(e) && e.id === RIG_EVENT.unclean;
export const isBlueScreen = (e: PCEvent) => e.kind === "crash" && /bugcheck|systemerrorreporting/i.test(e.source);
/** An event Windows writes at a start, about the stop before it. */
const writtenAtStart = (e: PCEvent) => !isUnclean(e) && (e.kind === "shutdown" || isBlueScreen(e));
const same = (a: PCEvent, b: PCEvent) => a.id === b.id && a.source.toLowerCase() === b.source.toLowerCase();

/** `main` with the others folded into it: their facts where it has none, and what they were in `also`. */
function fold(main: PCEvent, others: readonly PCEvent[], t = main.t): PCEvent {
  if (!others.length) return main;
  const facts = Object.assign({}, ...others.map((e) => e.facts), main.facts) as Record<string, string>;
  const also = [...(main.also ?? []), ...others.flatMap((e) => [{ t: e.t, source: e.source, id: e.id }, ...(e.also ?? [])]), ...(t !== main.t ? [{ t: main.t, source: main.source, id: main.id }] : [])];
  return { ...main, t, message: main.message || others.find((e) => e.message)?.message || "", ...(Object.keys(facts).length ? { facts } : {}), also };
}

/** The sudden stops and blue screens, one event each, at the moment the PC stopped where Rig knows it. */
function stops(list: readonly PCEvent[]): PCEvent[] {
  // A start writes each of these events once, so a second one of the same kind is another stop, however close.
  const starts: PCEvent[][] = [];
  for (const e of list.filter(writtenAtStart)) {
    const g = starts[starts.length - 1];
    if (g && e.t - g[g.length - 1].t <= BOOT_WRITES_MS && !g.some((x) => same(x, e))) g.push(e);
    else starts.push([e]);
  }
  const seen = new Map<PCEvent[], PCEvent>();
  const alone: PCEvent[] = [];
  for (const u of list.filter(isUnclean)) {
    const restarted = Number(u.facts?.restarted);
    const g = starts.find((g) => !seen.has(g) && (restarted > 0 ? Math.abs(g[0].t - restarted) <= BOOT_WRITES_MS : g[0].t >= u.t && g[0].t - u.t <= OFF_MAX_MS));
    if (g) seen.set(g, u); else alone.push(u);
  }
  return [...alone, ...starts.map((g) => {
    const main = g.find(isBlueScreen) ?? g.find((e) => /kernel-power/i.test(e.source)) ?? g[0];
    const u = seen.get(g);
    return fold(main, [...g.filter((e) => e !== main), ...(u ? [u] : [])], u?.t ?? main.t);
  })];
}

const sleepOf = (e: PCEvent): "sleep" | "wake" | null => e.kind !== "power" ? null
  : isRig(e) ? (e.id === RIG_EVENT.sleep ? "sleep" : e.id === RIG_EVENT.wake ? "wake" : null)
    : /kernel-power$/i.test(e.source) ? (e.id === 42 || e.id === 506 ? "sleep" : e.id === 507 ? "wake" : null)
      : /power-troubleshooter$/i.test(e.source) && e.id === 1 ? "wake" : null;

/** Each thing that happened once, newest first. Folding a folded list changes nothing. */
export function oneEach(events: readonly PCEvent[]): PCEvent[] {
  const list = [...events].sort((a, b) => a.t - b.t);
  const out: PCEvent[] = stops(list);
  const rigSleeps = list.filter((e) => isRig(e) && sleepOf(e));
  const crashes = list.filter((e) => /^application error$/i.test(e.source));
  const told = new Map<PCEvent, PCEvent[]>();
  const into = (main: PCEvent, e: PCEvent) => told.set(main, [...(told.get(main) ?? []), e]);
  const rest: PCEvent[] = [];
  for (const e of list) {
    if (writtenAtStart(e) || isUnclean(e)) continue;
    const kind = isRig(e) ? null : sleepOf(e);
    const twin = kind ? rigSleeps.find((r) => sleepOf(r) === kind && Math.abs(r.t - e.t) <= SAME_SLEEP_MS)
      // .NET writes a crash of its own app's a moment before Windows writes the same crash.
      : /^\.net runtime$/i.test(e.source) && e.id === 1026 ? crashes.find((c) => Math.abs(c.t - e.t) <= SAME_CRASH_MS && (!appOf(e) || appOf(e)!.toLowerCase() === appOf(c)?.toLowerCase())) : undefined;
    if (twin) into(twin, e); else rest.push(e);
  }
  for (const e of rest) out.push(fold(e, told.get(e) ?? []));
  return out.sort((a, b) => b.t - a.t);
}

/** When Windows last wrote about an event: for a stop, when it next started. It stays the same whichever of Rig's sources had it. */
export const writtenAt = (e: PCEvent) => Math.max(e.t, Number(e.facts?.restarted) || 0, ...(e.also ?? []).map((a) => a.t));

/** Every sudden stop with no blue screen in the days before `now`, newest first, the ones the person explained too. */
export const everyStop = (events: readonly PCEvent[], now: number, days: number): PCEvent[] =>
  oneEach(events).filter((e) => e.kind === "shutdown" && e.t <= now && now - e.t < days * 24 * HOUR);

/** The ones nobody has explained: what's counted, and what Rig looks for a cause of. */
export const suddenStops = (events: readonly PCEvent[], now: number, days: number): PCEvent[] =>
  everyStop(events, now, days).filter((e) => !explainedAs(e));

// ----- What the person says a stop was -----

/** Why a sudden stop needs no cause: the person held the button in, or the power went out. */
export type StopReason = "button" | "power";
/** What the person said, by when Windows wrote about each stop (writtenAt). */
export type StopsExplained = Record<string, StopReason>;
export const EXPLAINED_WORDS: Record<StopReason, string> = { button: "You held the power button.", power: "The power went out." };

export const explainedAs = (e: PCEvent): StopReason | null => (e.facts?.explained === "button" || e.facts?.explained === "power" ? e.facts.explained : null);
/** The same stop read from another log can be written a few minutes off. */
const SAME_STOP_MS = 10 * MIN;
const saidFor = (said: StopsExplained, e: PCEvent) => Object.entries(said).find(([at]) => Math.abs(Number(at) - writtenAt(e)) <= SAME_STOP_MS);

/** The list with what the person said on each stop it's about. Takes a list that's already one row per thing (oneEach). */
export function withExplained(events: PCEvent[], said: StopsExplained): PCEvent[] {
  if (!Object.keys(said).length) return events;
  return events.map((e) => {
    const why = e.kind === "shutdown" ? saidFor(said, e)?.[1] : undefined;
    return why ? { ...e, facts: { ...e.facts, explained: why } } : e;
  });
}

/** What was said with one stop's answer changed; null takes it back. Answers older than Windows keeps its log go. */
export function explainStop(said: StopsExplained, at: number, why: StopReason | null, now: number): StopsExplained {
  const kept = Object.fromEntries(Object.entries(said).filter(([t]) => Math.abs(Number(t) - at) > SAME_STOP_MS && now - Number(t) < 60 * 24 * HOUR));
  return why ? { ...kept, [at]: why } : kept;
}

/** What was kept on disk, only what fits. */
export const cleanExplained = (raw: unknown): StopsExplained => Object.fromEntries(Object.entries(raw && typeof raw === "object" ? raw : {}).filter((x): x is [string, StopReason] => Number(x[0]) > 0 && (x[1] === "button" || x[1] === "power")));

/** What Windows or Rig's recorder says the PC was doing as it stopped: going to sleep or asleep, or its power button held in. */
export function stopDuring(e: PCEvent): "sleep" | "button" | null {
  if (Number(e.facts?.powerButton) > 0) return "button";
  return Number(e.facts?.sleeping) > 0 || Number(e.facts?.asleep) > 0 ? "sleep" : null;
}

/** The same in a sentence, for a row about the stop. Empty when neither says. */
export const stopNote = (e: PCEvent) => (explainedAs(e) ? EXPLAINED_WORDS[explainedAs(e)!] : { sleep: "It was going to sleep or asleep at the time.", button: "The power button was held in.", none: "" }[stopDuring(e) ?? "none"]);
