// "What happened before it crashed?", "What changed this week?": what Windows logged and what Rig changed, as a short
// list in time order. A day of Windows' log is mostly noise, so it holds the few things a person would act on and says
// how many it left out.

import { appLink, stretchWords } from "../appLink";
import type { Change } from "../client";
import { CRASH_AFTER_DAYS } from "../drivers";
import type { IncidentKind } from "../incidents";
import { machineWord } from "../machineWord";
import { stopNote } from "../oneEach";
import { eventTitle, type PCEvent } from "../recordings";
import { changeTitle } from "./changeTitle";
import { none, textOf, timeOf, type Built, type VisualData, type VisualInput, type VisualKind } from "./data";
import { incidentOf } from "./incidentRef";
import type { EventsVisual, Span } from "./types";
import { installed, powerOf, weightOf } from "./weight";
import { visualText } from "./words";

const MIN = 6e4, H = 60 * MIN, DAY = 24 * H;
/** What's looked at around a moment. */
const BEFORE = 2 * H, AFTER = 30 * MIN;
/** How far back to look when nothing came right before it: a crash within this long of a change is often its doing. */
const REACH = CRASH_AFTER_DAYS * DAY;
const MOST = 8;
/** One restart writes up to three events, and one install up to two, this close together. */
const RESTART = 10 * MIN, INSTALL = 2 * MIN;

/** One row to be. `weight`: how much it matters, highest first. `entries`: how many things in the log it stands for. */
interface Thing { t: number; title: string; says?: string; weight: number; entries: number; times: number; event?: PCEvent; power?: "up" | "down" | "both"; change?: true }

const TROUBLE = new Set<PCEvent["kind"]>(["crash", "driver", "hardware", "shutdown", "disk"]);

const fromEvent = (e: PCEvent): Thing => {
  const says = e.kind === "shutdown" ? stopNote(e) : "", power = powerOf(e);
  return { t: e.t, title: eventTitle(e), ...(says ? { says } : {}), weight: weightOf(e), entries: 1, times: 1, event: e, ...(power ? { power } : {}), ...(installed(e) ? { change: true as const } : {}) };
};

const fromChange = (c: Change): Thing => ({
  t: Date.parse(c.at), title: changeTitle(c.applied.map((a) => a.step)), says: c.status === "undone" ? "Changed with Rig, then undone" : "Changed with Rig", weight: 3, entries: 1, times: 1, change: true,
});

/** The rows: what one restart or one install wrote is one thing, and the same thing again with nothing in between is a count. The moment asked about stays a row of its own. */
function fold(things: readonly Thing[], moment: Thing | undefined): Thing[] {
  const once: (Thing & { last: number })[] = [];
  for (const x of things) {
    const was = once.at(-1), near = was && was !== moment && x !== moment ? x.t - was.last : Infinity;
    if (was?.power === "down" && x.power && near <= RESTART) Object.assign(was, { entries: was.entries + 1, last: x.t }, x.power === "up" && { power: "both", title: "Windows restarted" });
    else if (was?.change && was.title === x.title && near <= INSTALL) Object.assign(was, { entries: was.entries + 1, last: x.t });
    else once.push(Object.assign(x, { last: x.t }, x.power && { title: x.power === "up" ? "Windows started" : "Windows shut down" }));
  }
  const out: Thing[] = [];
  for (const x of once) {
    const was = out.at(-1);
    if (was && was !== moment && x !== moment && was.title === x.title && was.says === x.says) { was.times++; was.entries += x.entries; } else out.push(x);
  }
  return out;
}

const AROUND: Record<IncidentKind, string> = {
  blueScreen: "Around the blue screen", shutdown: "Around the sudden shutdown", hardware: "Around the hardware error",
  driverReset: "Around the graphics driver reset", disk: "Around the drive problem", appCrash: "Around the app crash",
};

/** Everything that matters in a stretch, oldest first, and how much was in it altogether. */
function inside(d: VisualData, s: Span, changesOnly: boolean): { things: Thing[]; all: number } {
  const on = (t: number) => t >= s.from && t <= s.to;
  const things = [...d.events.filter((e) => on(e.t)).map(fromEvent), ...d.changes.map(fromChange).filter((c) => on(c.t))].filter((x) => !changesOnly || x.change).sort((a, b) => a.t - b.t);
  return { things: things.filter((x) => x.weight > 0), all: things.length };
}

const leftWords = (left: number, mattered: boolean) => {
  const one = left === 1;
  return mattered ? `These matter most. ${left.toLocaleString("en-US")} more ${one ? "is" : "are"} left out.` : `${left.toLocaleString("en-US")} smaller ${one ? "entry is" : "entries are"} left out, like sleep, services and minor errors.`;
};

function build(input: VisualInput, d: VisualData): Built {
  const word = machineWord(d.view.kind);
  if (!d.events.length && !d.changes.length) return none(`Rig has no crashes, installs or changes on record for this ${word}. Either there haven't been any, or Rig hasn't read Windows' log yet.`);
  const changesOnly = input.of === "changes";
  let span: Span, title = changesOnly ? "What changed" : "What happened", moment: PCEvent | undefined, at: number | undefined;
  const ref = textOf(input.incident);
  if (ref) {
    const found = incidentOf(ref, d);
    if ("none" in found || "visual" in found) return found;
    moment = found.event;
    title = AROUND[found.kind];
    at = moment.t;
    span = { from: at - BEFORE, to: at + AFTER };
  } else if (input.at !== undefined) {
    at = timeOf(input.at);
    if (at === undefined || at > d.now) return none("That time hasn't happened yet.", "at must be in the past.");
    title = "Around that time";
    span = { from: at - BEFORE, to: at + AFTER };
    const t = at, near = d.events.filter((e) => TROUBLE.has(e.kind) && e.t >= span.from && e.t <= span.to);
    if (near.length) moment = near.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
  } else {
    const to = Math.min(timeOf(input.to) ?? d.now, d.now), from = timeOf(input.from) ?? to - DAY;
    if (from >= to) return none("That time hasn't happened yet.", "from must be before to, and both in the past.");
    span = { from, to };
  }
  span.to = Math.min(span.to, d.now);

  let { things, all } = inside(d, span, changesOnly), back = "", wider = false;
  if (moment && !things.some((x) => x.t < moment.t)) {
    const wide = { from: moment.t - REACH, to: span.to }, further = inside(d, wide, changesOnly);
    if (further.things.some((x) => x.t < moment.t)) { span = wide; ({ things, all } = further); wider = true; back = "Nothing stands out in the 2 hours before it."; }
    else back = `Nothing else stands out in the ${CRASH_AFTER_DAYS} days before it.`;
  }
  const words = stretchWords(span.from, span.to, d.timeZone, d.now);
  if (!things.length) {
    return changesOnly ? none(`Rig has no record of an install, an update or a change of its own from ${words}.`, "Ask for a longer stretch, or leave out of for everything that was logged.")
      : none(`Nothing that matters was logged from ${words}: no crashes, resets, hardware errors, installs or changes.${all ? ` ${leftWords(all, false)}` : ""}`, "Ask for a longer stretch, or for an incident by its ref.");
  }

  const rows = fold(things, things.find((x) => !!moment && x.event === moment)), focus = at ?? span.to;
  const lead = rows.find((x) => !!moment && x.event === moment)
    ?? (at !== undefined ? rows.reduce((a, b) => (Math.abs(b.t - at) < Math.abs(a.t - at) ? b : a)) : rows.reduce((a, b) => (b.weight >= a.weight || changesOnly ? b : a)));
  const kept = new Set([...rows].sort((a, b) => Number(b === lead) - Number(a === lead) || b.weight - a.weight || Math.abs(a.t - focus) - Math.abs(b.t - focus)).slice(0, MOST));
  const left = all - [...kept].reduce((n, x) => n + x.entries, 0);
  const note = [back, left > 0 && leftWords(left, rows.length > kept.size)].filter(Boolean).join(" ");
  const shown = rows.filter((x) => kept.has(x));
  const visual: EventsVisual = {
    // Looked back further, the stretch is what was found in it: three days over two rows of one evening would only puzzle.
    kind: "events", title, span: wider ? { from: shown[0].t, to: shown[shown.length - 1].t } : span,
    rows: shown.map((x) => ({ t: x.t, title: x.title, ...(x.says ? { says: x.says } : {}), ...(x.times > 1 ? { times: x.times } : {}), ...(x === lead ? { lead: true as const } : {}) })),
    ...(note ? { note } : {}),
    open: moment ? appLink({ kind: "event", t: moment.t, source: moment.source, id: moment.id }) : appLink({ kind: "page", page: "events" }),
  };
  return { visual, says: visualText(visual, d) };
}

export const events: VisualKind = {
  what: "events",
  answers: "What happened before it crashed? What did my PC log last night? What changed this week? (A list of what happened, in order. For temperatures over the same time, use readings.)",
  takes: "one of: incident, the ref of a crash, reset or shutdown, for what came before it (without one, look up when it happened first); at, a moment, for the 2 hours before it and 30 minutes after; or from and to, a stretch (default the last 24 hours). of: changes, for only installs, updates and what Rig changed.",
  build,
};
