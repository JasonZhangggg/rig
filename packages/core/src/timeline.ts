// Rig's log over time, for the chat: Windows' events and Rig's own changes in one list in time order, over any stretch
// Rig kept; a short summary of what it holds; and one incident in full. Each event comes with its facts. Its message is
// text another program wrote, so it comes only when asked for.

import { changeLogCheck, type LogCheck } from "./changeCheck";
import type { Change } from "./client";
import { stopCode } from "./diagnose";
import { isBlueScreen } from "./oneEach";
import { incidents, type Incident, type IncidentKind, type LeadUp } from "./incidents";
import { LOG_RULES } from "./logReads";
import { eventKinds, eventTitle, isServiceChange, type EventKind, type EventLevel, type PCEvent } from "./recordings";

const H = 3_600_000, D = 24 * H;

/** What a timeline can hold: each kind of event, and rig for Rig's own changes. */
export type TimelineKind = EventKind | "rig";
export const TIMELINE_KINDS: TimelineKind[] = [...eventKinds.map((k) => k.kind), "rig"];
/** Most entries in one read. */
export const TIMELINE_MAX = 150;

export interface EventEntry {
  t: number;
  kind: EventKind;
  source: string;
  id: number;
  level: EventLevel;
  /** What it means, in plain words: the facts table's line for it, or Rig's own title. */
  what: string;
  facts?: Record<string, string>;
  /** What else Windows or Rig wrote about the same thing, like "EventLog 6008". */
  also?: string[];
  /** Only when asked for. */
  message?: string;
}

/** A change Rig made, by Rig's own words only: its title and reasons were written by an earlier answer. */
export interface ChangeEntry { t: number; kind: "rig"; id: string; status: Change["status"]; steps: string[] }

export type TimelineEntry = EventEntry | ChangeEntry;

export interface TimelineQuery {
  from: number;
  to: number;
  /** Only these kinds. */
  kinds?: TimelineKind[];
  /** Each event's message too. */
  text: boolean;
  /** One incident's detail instead, by the chat's ref for it, like i2. */
  incident?: string;
}

export interface Timeline {
  /** The window, its start moved up to where Rig's log begins. */
  from: number;
  to: number;
  /** Oldest first: the newest TIMELINE_MAX in the window. */
  entries: TimelineEntry[];
  /** How many earlier entries in the window were left out. */
  leftOut: number;
}

export interface IncidentDetail {
  kind: IncidentKind;
  start: number;
  end: number;
  events: EventEntry[];
  before: LeadUp[];
  /** Rig's changes in the day before it, each applied one with its check against Windows' logs. */
  changes: (ChangeEntry & { logCheck?: LogCheck })[];
}

export interface LogSummary {
  /** The oldest event Rig kept. */
  since: number;
  incidents: Record<Span, Partial<Record<IncidentKind, number>>>;
  /** Events of kind change: updates, driver and app installs. */
  installsAndUpdates: Record<Span, number>;
}

const SPANS = { last7Days: 7, last30Days: 30 } as const;
type Span = keyof typeof SPANS;
const perSpan = <T>(now: number, f: (from: number) => T) =>
  Object.fromEntries(Object.entries(SPANS).map(([span, days]) => [span, f(now - days * D)])) as Record<Span, T>;

const oldest = (ts: number[]) => (ts.length ? ts.reduce((a, b) => Math.min(a, b)) : undefined);

/** Where Rig's log begins: its oldest event or change. */
export const keptSince = (events: readonly PCEvent[], changes: readonly Change[]) => oldest([...events.map((e) => e.t), ...changes.map((c) => Date.parse(c.at))]);

/** How far back Rig's log goes, and how many incidents and installs it holds for the last week and month. Undefined with no events. */
export function logSummary(events: readonly PCEvent[], now: number): LogSummary | undefined {
  const since = oldest(events.map((e) => e.t));
  if (since == null) return undefined;
  const found = incidents(events);
  return {
    since,
    incidents: perSpan(now, (from) => {
      const counts: Partial<Record<IncidentKind, number>> = {};
      for (const i of found) if (i.start >= from) counts[i.kind] = (counts[i.kind] ?? 0) + 1;
      return counts;
    }),
    installsAndUpdates: perSpan(now, (from) => events.filter((e) => e.kind === "change" && !isServiceChange(e) && e.t >= from).length),
  };
}

const factLine = (e: PCEvent) => LOG_RULES.facts.find((f) => f.provider.toLowerCase() === e.source.toLowerCase() && f.ids.includes(e.id))?.says;

export function eventEntry(e: PCEvent, text = false): EventEntry {
  const stop = isBlueScreen(e) ? stopCode(e.message) : null;
  const facts = { ...(stop && { stopCode: `0x${stop.toString(16).padStart(8, "0")}` }), ...e.facts };
  return {
    t: e.t, kind: e.kind, source: e.source, id: e.id, level: e.level,
    // Rig's titles can take an app's name from the message, so without text they're worked out without it.
    what: factLine(e) ?? eventTitle(text ? e : { ...e, message: "" }),
    ...(Object.keys(facts).length > 0 && { facts }),
    ...(e.also?.length && { also: [...new Set(e.also.map((a) => `${a.source} ${a.id}`))] }),
    ...(text && !!e.message && { message: e.message }),
  };
}

/** What kind of step a change made, in Rig's own words. */
export const changeStepKind = (step: Change["applied"][number]["step"]) => (step.kind === "fix" ? step.call.kind : step.kind === "native" ? step.op.name : "command");

const changeEntry = (c: Change): ChangeEntry => ({ t: Date.parse(c.at), kind: "rig", id: c.id, status: c.status, steps: c.applied.map((a) => changeStepKind(a.step)) });

/** Windows' events and Rig's changes in a window, in time order. */
export function timeline(events: readonly PCEvent[], changes: readonly Change[], q: TimelineQuery, max = TIMELINE_MAX): Timeline {
  const since = keptSince(events, changes);
  const from = since == null ? q.from : Math.max(q.from, since), to = q.to;
  const want = (kind: TimelineKind, t: number) => (!q.kinds || q.kinds.includes(kind)) && t >= from && t <= to;
  const all: TimelineEntry[] = [
    ...events.filter((e) => want(e.kind, e.t)).map((e) => eventEntry(e, q.text)),
    ...changes.map(changeEntry).filter((c) => want("rig", c.t)),
  ].sort((a, b) => a.t - b.t);
  const entries = all.slice(-max);
  return { from, to, entries, leftOut: all.length - entries.length };
}

/** One incident in full: every event in it, what came before it, and Rig's changes in the day before. */
export function incidentDetail(inc: Incident, events: readonly PCEvent[], changes: readonly Change[], now: number, text = false): IncidentDetail {
  return {
    kind: inc.kind, start: inc.start, end: inc.end,
    events: inc.events.map((e) => eventEntry(e, text)),
    before: inc.before,
    changes: changes.filter((c) => { const t = Date.parse(c.at); return t >= inc.start - D && t <= inc.start; })
      .map((c) => ({ ...changeEntry(c), ...(c.status === "applied" && { logCheck: changeLogCheck(c, events, now) }) }))
      .sort((a, b) => a.t - b.t),
  };
}

const WITH_OFFSET = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,9})?)?(Z|[+-]\d\d:\d\d)$/i;
const time = (v: unknown) => (v == null || v === "" ? undefined : typeof v === "string" && WITH_OFFSET.test(v.trim()) ? Date.parse(v.trim()) : NaN);

/** Checks a timeline read the model asked for. The window defaults to the 24 hours before to, and to to now. */
export function checkTimelineQuery(r: Record<string, unknown>, now: number): TimelineQuery | string {
  if (r.text !== undefined && typeof r.text !== "boolean") return "text must be true or false.";
  const text = r.text === true;
  if (r.incident !== undefined && r.incident !== "") {
    if (typeof r.incident !== "string" || !/^i[1-9]\d{0,3}$/.test(r.incident.trim())) return "incident must be an incident's ref from the PC block, like i1.";
    return { from: 0, to: now, text, incident: r.incident.trim() };
  }
  const asked = { from: time(r.from), to: time(r.to) };
  if (Number.isNaN(asked.from) || Number.isNaN(asked.to)) return "from and to must be ISO times with the UTC offset, like nowISO in the PC block.";
  const to = Math.min(asked.to ?? now, now), from = asked.from ?? to - D;
  if (from >= to) return "from must be before to, and before now.";
  let kinds: TimelineKind[] | undefined;
  if (r.kinds !== undefined) {
    if (!Array.isArray(r.kinds) || !r.kinds.every((k) => TIMELINE_KINDS.includes(k as TimelineKind))) return `kinds must be some of ${TIMELINE_KINDS.join(", ")}.`;
    if (r.kinds.length) kinds = [...new Set(r.kinds as TimelineKind[])];
  }
  return { from, to, text, ...(kinds && { kinds }) };
}
