// "What happened before it crashed?", "What changed this week?": what Windows logged and what Rig changed, as a short
// list in time order. A day of Windows' log is mostly noise, so it holds the few things a person would act on and says
// how many it left out.

import { appLink, stretchWords } from "../appLink";
import { stepsTitle, type Step } from "../change";
import { describeChange } from "../changes";
import type { Change } from "../client";
import { CRASH_AFTER_DAYS } from "../drivers";
import { incidentKinds, incidents, type IncidentKind } from "../incidents";
import { machineWord } from "../machineWord";
import { isBlueScreen, stopNote } from "../oneEach";
import { eventTitle, isServiceChange, type PCEvent } from "../recordings";
import { RECIPES, recipeCommand, recipeSetting, type RecipeStep } from "../shorthand";
import { none, textOf, timeOf, type Built, type VisualData, type VisualInput, type VisualKind } from "./data";
import type { EventsVisual, Span } from "./types";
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

/** Windows starting or shutting down, apart from sleep and the charger, which happen all day. */
const powerOf = (e: PCEvent): "up" | "down" | null =>
  /^microsoft-windows-kernel-general$/i.test(e.source) ? (e.id === 12 ? "up" : e.id === 13 ? "down" : null) : /^user32$/i.test(e.source) && e.id === 1074 ? "down" : null;
/** An install or update Windows names. One it only half describes ("Something was installed") tells a person nothing. */
const installed = (e: PCEvent) => e.kind === "change" && !isServiceChange(e) && (!!describeChange(e) || (/windowsupdateclient/i.test(e.source) && e.id === 20) || (/^msiinstaller$/i.test(e.source) && e.id === 1034));

function weightOf(e: PCEvent): number {
  if (isBlueScreen(e) || e.kind === "shutdown" || (e.kind === "hardware" && e.level !== "warning")) return 5;
  if (e.kind === "driver" || e.kind === "disk" || e.kind === "hardware") return 4;
  if (installed(e)) return 3;
  if (e.kind === "crash") return 2;
  return powerOf(e) ? 1 : 0;
}
const TROUBLE = new Set<PCEvent["kind"]>(["crash", "driver", "hardware", "shutdown", "disk"]);

const fromEvent = (e: PCEvent): Thing => {
  const says = e.kind === "shutdown" ? stopNote(e) : "", power = powerOf(e);
  return { t: e.t, title: eventTitle(e), ...(says ? { says } : {}), weight: weightOf(e), entries: 1, times: 1, event: e, ...(power ? { power } : {}), ...(installed(e) ? { change: true as const } : {}) };
};

let recipes: Map<string, RecipeStep> | undefined;
/** Rig's own recipe for a command, found by the script it ran: a command is kept without the recipe it came from. */
function recipeRun(run: string): RecipeStep | undefined {
  recipes ??= new Map(RECIPES.flatMap((r) => {
    const params = Object.entries(r.params), [name, p] = params[0] ?? [];
    const steps: RecipeStep[] = !params.length ? [{ kind: "recipe", id: r.id, params: {} }] : params.length === 1 && "values" in p! ? p.values.map((v) => ({ kind: "recipe", id: r.id, params: { [name!]: v } })) : [];
    return steps.flatMap((s) => { const c = recipeCommand(s); return typeof c === "string" ? [] : [[c.run, s] as const]; });
  }));
  return recipes.get(run);
}

/** A change in Rig's own words. Its title and a command's sentence were written by an earlier answer, so neither is used. */
function changeTitle(steps: readonly Step[]): string {
  if (steps.length !== 1) return `Made ${steps.length} changes`;
  const [s] = steps;
  if (s.kind !== "command") return stepsTitle([s]);
  const step = recipeRun(s.cmd.run), set = step && recipeSetting(step);
  if (set) return set.turn ? `Turned ${set.name} ${set.turn}` : `Changed ${set.name}`;
  return step ? `Changed ${RECIPES.find((r) => r.id === step.id)!.title}` : "Ran a command";
}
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
    // The same list and order as the PC block's incidents, so a ref means the same one.
    const list = incidents(d.events), found = /^i[1-9]\d{0,3}$/.test(ref) ? list[Number(ref.slice(1)) - 1] : undefined;
    if (!list.length) return none(`Rig has no crashes, graphics resets or sudden shutdowns on record for this ${word}.`);
    if (!found) return none("Rig has no record of that problem.", `incident goes from i1, the newest, to i${list.length}.`);
    const is = incidentKinds.find((k) => k.kind === found.kind)!.is;
    moment = found.events.find(is)!;
    title = AROUND[found.kind];
    at = moment.t;
    span = { from: at - BEFORE, to: at + AFTER };
  } else if (input.at !== undefined) {
    at = timeOf(input.at);
    if (at === undefined) return none("Rig couldn't tell which moment was meant.", "at must be ISO 8601 with the UTC offset, like nowISO.");
    if (at > d.now) return none("That time hasn't happened yet.", "at must be in the past.");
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

  let { things, all } = inside(d, span, changesOnly), back = "";
  if (moment && !things.some((x) => x.t < moment.t)) {
    const wide = { from: moment.t - REACH, to: span.to }, further = inside(d, wide, changesOnly);
    if (further.things.some((x) => x.t < moment.t)) { span = wide; ({ things, all } = further); back = `Nothing that matters was logged in the 2 hours before it, so this goes back ${CRASH_AFTER_DAYS} days.`; }
    else back = `Nothing else that matters was logged in the ${CRASH_AFTER_DAYS} days before it.`;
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
  const visual: EventsVisual = {
    kind: "events", title, span,
    rows: rows.filter((x) => kept.has(x)).map((x) => ({ t: x.t, title: x.title, ...(x.says ? { says: x.says } : {}), ...(x.times > 1 ? { times: x.times } : {}), ...(x === lead ? { lead: true as const } : {}) })),
    ...(note ? { note } : {}),
    open: moment ? appLink({ kind: "event", t: moment.t, source: moment.source, id: moment.id }) : appLink({ kind: "page", page: "events" }),
  };
  return { visual, says: visualText(visual, d) };
}

export const events: VisualKind = {
  what: "events",
  answers: "What happened before it crashed? What did my PC log last night? What changed this week? (A list of what happened, in order. For temperatures over the same time, use readings.)",
  fields: ["incident", "at", "from", "to", "of"],
  takes: "one of: incident, the ref of a crash, reset or shutdown, for what came before it; at, a moment, for the 2 hours before it and 30 minutes after; or from and to, a stretch (default the last 24 hours). of: changes, for only installs, updates and what Rig changed.",
  build,
};
