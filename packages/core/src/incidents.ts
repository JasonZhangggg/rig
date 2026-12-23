// Incidents: a crash, a graphics reset or a sudden shutdown, with the events that
// came with it and the warnings and changes in the half hour before. Windows logs
// one problem as several events (a blue screen leaves its report, Kernel-Power 41
// and EventLog 6008 at the next boot), so they read as one problem here.

import { explainedAs, isBlueScreen, isUnclean } from "./oneEach";
import { type EventKind, type EventLevel, type PCEvent } from "./recordings";

export type IncidentKind = "blueScreen" | "shutdown" | "hardware" | "driverReset" | "disk" | "appCrash";

const serious = (e: PCEvent) => e.level === "error" || e.level === "critical";

/** The events that start an incident, highest rank first. An incident takes the highest-ranked kind among its events. */
export const incidentKinds: { kind: IncidentKind; is: (e: PCEvent) => boolean }[] = [
  { kind: "blueScreen", is: (e) => isBlueScreen(e) },
  { kind: "shutdown", is: (e) => e.kind === "shutdown" && !explainedAs(e) },
  { kind: "hardware", is: (e) => e.kind === "hardware" && serious(e) },
  { kind: "driverReset", is: (e) => e.kind === "driver" },
  { kind: "disk", is: (e) => e.kind === "disk" && serious(e) },
  { kind: "appCrash", is: (e) => e.kind === "crash" },
];

/** Events of one source and id in the half hour before an incident. */
export interface LeadUp {
  source: string;
  id: number;
  kind: EventKind;
  /** The worst of them. */
  level: EventLevel;
  count: number;
  first: number;
  last: number;
  /** The newest one's. */
  facts?: Record<string, string>;
}

export interface Incident {
  kind: IncidentKind;
  start: number;
  end: number;
  /** The events that make it up, oldest first. */
  events: PCEvent[];
  /** Warnings, errors and changes in the half hour before it, newest first. */
  before: LeadUp[];
}

const JOIN_MS = 10 * 60_000;
const BOOT_MS = 24 * 60 * 60_000;
const LEAD_MS = 30 * 60_000;
const MAX_LEAD_UPS = 8;
const LEVELS: EventLevel[] = ["critical", "error", "warning", "info"];

/** The incidents in a list of events, newest first. */
export function incidents(events: readonly PCEvent[]): Incident[] {
  const rank = (e: PCEvent) => incidentKinds.findIndex((k) => k.is(e));
  const anchors = events.filter((e) => rank(e) >= 0).sort((a, b) => a.t - b.t);
  const runs: PCEvent[][] = [];
  for (const e of anchors) {
    const run = runs[runs.length - 1];
    const last = run?.[run.length - 1];
    // Each stop is written once per start, so the same event again is another stop, however soon it came.
    const again = run && loggedAtBoot(e) && run.some((x) => x.id === e.id && x.source === e.source);
    if (last && !again && (e.t - last.t <= JOIN_MS || (isUnclean(last) && loggedAtBoot(e) && e.t - last.t <= BOOT_MS))) run.push(e);
    else runs.push([e]);
  }
  const taken = new Set(anchors);
  return runs.reverse().map((run) => {
    const start = run[0].t;
    return {
      kind: incidentKinds[Math.min(...run.map(rank))].kind, start, end: run[run.length - 1].t, events: run,
      before: leadUp(events.filter((e) => e.t >= start - LEAD_MS && e.t < start && !taken.has(e))),
    };
  });
}

// Windows logs a crash or a sudden stop when it next starts, maybe hours later. Rig's recorder knows when the PC
// stopped, so those events join that stop, and the half hour before the incident is the half hour before the crash.
const loggedAtBoot = (e: PCEvent) => !isUnclean(e) && (e.kind === "shutdown" || isBlueScreen(e));

function leadUp(events: PCEvent[]): LeadUp[] {
  const groups = new Map<string, LeadUp>();
  const worth = (e: PCEvent) => e.kind === "change" || (e.kind !== "power" && e.level !== "info");
  for (const e of events.filter(worth).sort((a, b) => b.t - a.t)) {
    const key = `${e.source}|${e.id}`;
    const g = groups.get(key);
    if (!g) { groups.set(key, { source: e.source, id: e.id, kind: e.kind, level: e.level, count: 1, first: e.t, last: e.t, ...(e.facts && { facts: e.facts }) }); continue; }
    g.count++;
    g.first = e.t;
    if (LEVELS.indexOf(e.level) < LEVELS.indexOf(g.level)) g.level = e.level;
  }
  return [...groups.values()].slice(0, MAX_LEAD_UPS);
}
