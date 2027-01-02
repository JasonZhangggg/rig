// "How much did I play this week?", "Is it getting hotter lately?": one column for each of the last days, or for each
// start of Windows. A day Rig knows nothing of is null, never zero.

import { appLink } from "../appLink";
import { cleanBoots } from "../boot";
import { asPlayed } from "../history";
import { incidentKinds, incidents } from "../incidents";
import { gameRuns, highest, median, sumPlay, tempSubject } from "../insights";
import { HISTORY_WINDOW_MS } from "../model";
import { oneEach } from "../oneEach";
import { eventTitle } from "../recordings";
import { alike } from "./alike";
import { none, textOf, timeOf, type Built, type VisualData, type VisualInput, type VisualKind } from "./data";
import { lastDays } from "./localDays";
import { readingName } from "./readings";
import type { ColumnsVisual, EventsVisual } from "./types";
import { day, figure, visualText } from "./words";

const HOUR = 36e5, DAY = 24 * HOUR;
const LENGTHS = [7, 14, 30];
/** As many crashes as read as a list. */
const LISTED = 8;
/** A day's play runs to 6 AM, as on Home and the Games page, so a late night stays with the day it started in. */
const PLAY_OPENS = 6;
const tenth = (h: number) => Math.round(h * 10) / 10;

/** The tallest column, the latest of those as tall. */
const tallest = (cols: ColumnsVisual["cols"]) => cols.reduce((b, c, i) => (c.v != null && c.v >= (cols[b]?.v ?? 0) ? i : b), 0);
const known = (cols: ColumnsVisual["cols"]) => cols.filter((c) => c.v != null).length;
const ofDays = (k: number, n: number) => (k < n ? ` Rig only has readings from ${k} of those days.` : "");

async function play(n: number, d: VisualData): Promise<Built> {
  const points = (await d.history("30d")).filter((p) => p.t <= d.now).map(asPlayed), runs = gameRuns(points, d.now);
  const mids = lastDays(n, d.now, d.timeZone), opens = lastDays(n, d.now, d.timeZone, PLAY_OPENS);
  // Before 6 AM today's play hasn't begun: tonight's still counts as yesterday's.
  const days = opens.flatMap((from, i) => (from <= d.now ? [{ t: mids[i], from, to: opens[i + 1] ?? d.now }] : []));
  const during = (from: number, to: number) => sumPlay(runs.map((r) => ({ name: r.name, hours: Math.max(0, Math.min(r.to, to) - Math.max(r.from, from)) / HOUR })).filter((r) => r.hours > 0));
  const cols = days.map(({ t, from, to }) => ({ t, v: points.some((p) => p.t + HISTORY_WINDOW_MS > from && p.t < to) ? tenth(during(from, to).reduce((h, g) => h + g.hours, 0)) : null }));
  const k = known(cols);
  if (!k) return none(`Rig has no readings from the last ${n} days: neither it nor its background recorder was running.`);
  if (!cols.some((c) => c.v)) return none(`Rig didn't see a game running in the last ${n} days.${ofDays(k, n)}`);
  const visual: ColumnsVisual = { kind: "columns", title: "Hours played each day", span: { from: mids[0], to: cols[cols.length - 1].t }, unit: "hours", each: "day", cols, lead: tallest(cols), sum: tenth(cols.reduce((h, c) => h + (c.v ?? 0), 0)), open: appLink({ kind: "page", page: "games" }) };
  const by = during(opens[0], d.now);
  return { visual, says: `${visualText(visual, d)}\nBy game: ${by.slice(0, 5).map((g) => `${g.name} ${figure(tenth(g.hours), "hours")}`).join(", ")}.` };
}

function crashes(n: number, d: VisualData): Built {
  const events = oneEach(d.events).filter((e) => e.t <= d.now);
  if (!events.length) return none("Rig hasn't read Windows' event log for this PC, so it can't say how often it crashed.");
  // The log tells of a day only from its first entry on, so a quiet day before that isn't a day without a crash.
  const oldest = events[events.length - 1].t, days = lastDays(n, d.now, d.timeZone);
  const found = incidents(events).filter((i) => i.start >= days[0]), stops = found.filter((i) => i.kind === "blueScreen" || i.kind === "shutdown");
  const cols = days.map((t, i) => {
    const v = stops.filter((x) => x.start >= t && x.start < (days[i + 1] ?? Infinity)).length;
    return { t, v: v || t >= oldest ? v : null };
  });
  const apps = found.filter((i) => i.kind === "appCrash").length, also = apps ? `Apart from these, Windows logged ${figure(apps, "times")} that an app crashed or stopped responding.` : undefined;
  if (!stops.length) return none(`Windows logged no blue screens or sudden shutdowns ${oldest > days[0] ? `since ${day(oldest, d)}, as far back as its log goes` : `in the last ${n} days`}.`, also);
  const blue = stops.filter((i) => i.kind === "blueScreen").length, open = appLink({ kind: "page", page: "events" }), title = "Blue screens and sudden shutdowns";
  const since = oldest > days[0] ? `Windows' log only goes back to ${day(oldest, d)}.` : undefined;
  // A handful reads best as what they are: when each one was, and which kind. Columns are for seeing many at once.
  const visual: EventsVisual | ColumnsVisual = stops.length <= LISTED ? {
    kind: "events", title, span: { from: days[0], to: d.now },
    rows: [...stops].sort((a, b) => a.start - b.start).map((i, n) => ({ t: i.start, title: eventTitle(i.events.find(incidentKinds.find((k) => k.kind === i.kind)!.is)!), ...(n === stops.length - 1 ? { lead: true as const } : {}) })),
    ...(since ? { note: since } : {}), open,
  } : { kind: "columns", title, span: { from: days[0], to: d.now }, unit: "times", each: "day", cols, lead: tallest(cols), sum: stops.length, open };
  return { visual, says: `${visualText(visual, d)}\nIn all: ${stops.length} in the last ${n} days, of them blue screens: ${blue}.${also ? ` ${also}` : ""}` };
}

async function heat(n: number, input: VisualInput, d: VisualData): Promise<Built> {
  const days = lastDays(n, d.now, d.timeZone), points = (await d.history("30d")).filter((p) => p.t >= days[0] && p.t <= d.now).map(asPlayed);
  const asked = textOf(input.part), part = asked === "cpu" || asked === "gpu" ? asked : tempSubject(points, d.view.kind), name = readingName(part, d.view.kind === "laptop");
  const cols = days.map((t, i) => ({ t, v: highest(points.flatMap((p) => (p.t >= t && p.t < (days[i + 1] ?? Infinity) && p[part] != null ? [p[part]] : []))) })), k = known(cols);
  if (k < 2) return none(k ? `Rig has ${name.toLowerCase()} temperatures from only one of the last ${n} days, so it can't show a change.` : `Rig has no ${name.toLowerCase()} temperatures from the last ${n} days.`);
  // A day's highest follows what was played that day, so whether it's getting hotter is read from the same use in each half.
  const late = Math.ceil(n / 2), cut = days[n - late];
  const same = alike(points.filter((p) => p.t < cut), points.filter((p) => p.t >= cut), part).find((a) => a.use !== "gaming");
  const visual: ColumnsVisual = {
    kind: "columns", title: `${name}, hottest each day`, span: { from: days[0], to: d.now }, unit: "temp", each: "day", cols, lead: tallest(cols),
    ...(same ? { note: `${same.name}, it was mostly ${same.now}°C in the last ${late} days and ${same.was}°C in the ${n - late} days before.` } : {}),
    open: appLink({ kind: "logs", from: days[0], to: Math.round(d.now), part }),
  };
  return { visual, says: `${visualText(visual, d)}\n${same ? "Whether it's getting hotter is in that last line, which compares the same use. Under 3°C apart is no clear change." : "There wasn't enough of the same use in both halves to say whether it's getting hotter: a day's highest follows what was played."}` };
}

function starts(n: number, d: VisualData): Built {
  const boots = d.facts?.boots, from = lastDays(n, d.now, d.timeZone)[0];
  if (!boots) return none(d.facts ? "Rig can't see how long Windows takes to start on this PC." : "How long Windows takes to start can only be read in the Rig app on that PC.");
  const list = cleanBoots(boots).filter((b) => b.t >= from && b.t <= d.now).slice(0, 30).reverse();
  if (list.length < 2) return none(`Windows timed ${list.length ? "only one start" : "no starts"} on this PC in the last ${n} days, so there's nothing to compare. It doesn't time every one.`, n < 30 ? "Ask from 30 days ago for more." : undefined);
  // Time to the desktop when every start has it, else the whole start, so the columns are alike.
  const desk = list.every((b) => b.mainMs), cols = list.map((b) => ({ t: b.t, v: Math.round((desk ? b.mainMs! : b.ms) / 1000) }));
  const visual: ColumnsVisual = {
    kind: "columns", title: desk ? "Time to reach the desktop, each start" : "Time Windows took to start", span: { from: list[0].t, to: d.now }, unit: "seconds", each: "start", cols, lead: cols.length - 1,
    open: appLink({ kind: "open", what: "startupApps" }),
  };
  return { visual, says: `${visualText(visual, d)}\nThe last start: ${figure(cols[cols.length - 1].v, "seconds")}. The ones before it, usually: ${figure(median(cols.slice(0, -1).map((c) => c.v))!, "seconds")}.` };
}

/** Each thing counted, and how many days it looks back when the call doesn't say. */
const COUNTS: Record<string, { days: number; build: (n: number, input: VisualInput, d: VisualData) => Promise<Built> | Built }> = {
  play: { days: 7, build: (n, _i, d) => play(n, d) },
  crashes: { days: 30, build: (n, _i, d) => crashes(n, d) },
  heat: { days: 14, build: heat },
  starts: { days: 30, build: (n, _i, d) => starts(n, d) },
};

export const days: VisualKind = {
  what: "days",
  answers: "How much did I play this week? How often has it crashed this month? Is it getting hotter lately? Is it starting slower? (Day by day. For readings within a day, use readings; for before and after one change, use before_after.)",
  takes: "of: play, crashes, heat or starts. from: about how far back, drawn as the last 7, 14 or 30 days; leave out for what fits. Rig can't look back further here, so say so when they ask about longer ago. part: cpu or gpu, for heat.",
  build(input, d) {
    const of = textOf(input.of), from = timeOf(input.from);
    if (!Object.hasOwn(COUNTS, of)) return none("Rig has nothing like that to count.", `of must be one of: ${Object.keys(COUNTS).join(", ")}.`);
    const back = from === undefined ? COUNTS[of].days : Math.floor((d.now - from) / DAY);
    return COUNTS[of].build(LENGTHS.find((n) => back <= n) ?? 30, input, d);
  },
};
