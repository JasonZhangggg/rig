// "Did cleaning the dust help?": what a reading mostly was before something changed and since, in the same kind of use.

import { appLink } from "../appLink";
import { asPlayed } from "../history";
import { tempSubject } from "../insights";
import { MEASURE_DAYS, MEASURE_MIN_WINDOWS, MEASURE_NOISE, afterChange, measurable } from "../measure";
import { HISTORY_WINDOW_MS, type HistoryKey, type HistoryPoint } from "../model";
import { WARMING_MIN_DIFF, cleanGain } from "../games";
import { limitsOf } from "../recordings";
import { alike } from "./alike";
import { changeTitle } from "./changeTitle";
import { none, textOf, timeOf, type Built, type VisualData, type VisualInput, type VisualKind } from "./data";
import { MEASURES, isMeasure, readingName, type Measure } from "./readings";
import type { PairsVisual } from "./types";
import { day, figure, visualText } from "./words";

const DAY = 864e5, SPAN = MEASURE_DAYS * DAY;

/** What the time before and the time after are on either side of. */
interface Moment { at: number; from: number; until: number; what: string; measure: Measure; open?: string; cleaned?: true }

function momentOf(input: VisualInput, d: VisualData): Moment | Built {
  const id = textOf(input.change_id, 200);
  if (id) {
    const c = d.changes.find((x) => x.id === id);
    if (!c) return none("Rig has no record of that change.", `The changes Rig has, by id as data: ${d.changes.slice(0, 8).map((x) => `${x.id}: ${changeTitle(x.applied.map((a) => a.step))}, ${day(Date.parse(x.at), d)}`).join("; ") || "none"}.`);
    const at = Date.parse(c.at), title = changeTitle(c.applied.map((a) => a.step)), lightens = measurable(c);
    if (c.status === "undone") return none("That change has been undone, so there's no time with it still on to compare.");
    const after = lightens ? afterChange(c, d.facts?.boots, d.now) : { from: at, until: Math.min(d.now, c.drift ? Date.parse(c.drift.at) : Infinity) };
    if (after.from == null) return none("That change takes hold when Windows starts again, and Rig hasn't seen a start since.", "Ask them to restart and use the PC for a few hours, then look again.");
    return { at, from: after.from, until: after.until, what: `${title}, ${day(at, d)}`, measure: lightens ? "memory" : "temperature", open: appLink({ kind: "change", id: c.id }) };
  }
  const given = input.at !== undefined, cleaned = d.view.cleanedAt ? Date.parse(d.view.cleanedAt) : NaN;
  const at = given ? timeOf(input.at) : Number.isFinite(cleaned) ? cleaned : undefined;
  if (at === undefined) return none("Rig doesn't know when that was, so it can't tell before from after. Tell it the day and it can compare.", "Ask what day they did it, and pass it as at. For a change Rig made, pass its change_id.");
  const dusted = Number.isFinite(cleaned) && Math.abs(at - cleaned) < DAY;
  return { at, from: at, until: d.now, ...(dusted ? { cleaned: true as const } : {}), what: given ? `Before and after ${day(at, d)}` : `Cleaned ${day(at, d)}`, measure: "temperature" };
}

const hours = (windows: number): string => {
  const min = (windows * HISTORY_WINDOW_MS) / 60_000;
  return !min ? "none" : min < 60 ? `${min} minutes` : figure(min / 60, "hours");
};

/** Why one side is too short to compare: "only 2 hours of gaming and 40 minutes at rest since then". */
function tooShort(side: readonly HistoryPoint[], when: string): string | null {
  const game = side.filter((p) => p.game).length, idle = side.filter((p) => !p.busy).length;
  if (game >= MEASURE_MIN_WINDOWS || idle >= MEASURE_MIN_WINDOWS) return null;
  const has = [game && `${hours(game)} of gaming`, idle && `${hours(idle)} at rest`].filter(Boolean).join(" and ");
  return `Rig has ${has ? `only ${has}` : "too few readings"} ${when}. It needs 3 hours of the same kind of use on both sides to compare fairly.`;
}

const titleOf = (measure: Measure, part: string) => ({
  temperature: `${part} temperature`, usage: `How hard the ${part.toLowerCase()} worked`, fans: "Fastest fan", memory: "Memory in use", drive: "Drive temperature", motherboard: "Motherboard temperature",
})[measure];
const LOGS_PART: Record<HistoryKey, string> = { cpu: "cpu", gpu: "gpu", cpuLoad: "cpu", gpuLoad: "gpu", fan: "fans", mem: "ram", drive: "ssd", board: "motherboard" };

async function build(input: VisualInput, d: VisualData): Promise<Built> {
  const m = momentOf(input, d);
  if ("none" in m || "visual" in m) return m;
  if (m.at > d.now) return none("That hasn't happened yet, so there's nothing to compare.");
  if (d.now - m.at > 30 * DAY) return none("That was more than 30 days ago, and Rig keeps readings for 30 days.");
  const points = (await d.history("30d")).map(asPlayed);
  const measure = isMeasure(input.measure) ? input.measure : m.measure, keys: readonly HistoryKey[] = MEASURES[measure].keys;
  const chip = input.part === "cpu" || input.part === "gpu" ? input.part : tempSubject(points, d.view.kind);
  const k = keys.length > 1 ? keys[chip === "cpu" ? 0 : 1] : keys[0];
  const read = points.filter((p) => p[k] != null);
  const before = read.filter((p) => p.t >= m.at - SPAN && p.t + HISTORY_WINDOW_MS <= m.at), after = read.filter((p) => p.t >= m.from && p.t < Math.min(m.until, m.from + SPAN));
  const kind = measure === "usage" ? "readings of how hard it worked" : `${measure} readings`;
  // The Fans page measures a cleaning in the same game over the month on each side. This answers the same question, so it gives the same figures.
  const gain = measure === "temperature" && m.cleaned ? cleanGain(points, m.at, d.now, d.view) : null, same = gain?.part === k ? gain : null;
  if (!same && !before.length) return none(`Rig has no ${kind} from the week before that, so there's nothing to compare with.`);
  if (!same && !after.length) return none(`Rig has no ${kind} since then yet.`);
  // What lightens a PC shows when nothing else runs; heat shows under load.
  const like = alike(before, after, k);
  const rows = (same ? [{ use: "game" as const, name: `In ${same.game}`, was: same.before, now: same.after }, ...like.filter((r) => r.use === "idle")] : like).sort((a, b) => (measure === "memory" ? Number(b.use === "idle") - Number(a.use === "idle") : 0));
  if (!rows.length) return none(tooShort(after, "since then") ?? tooShort(before, "from the week before") ?? "The PC was used differently before and after, so there's no like with like to compare.");
  const limits = limitsOf(d.view), limit = k === "gpu" ? { v: limits.gpu, guess: limits.gpuGuess } : k === "cpu" ? { v: limits.cpu, guess: limits.cpuGuess } : undefined;
  const of = MEASURES[measure].unit === "percent" ? { v: 100 } : limit?.v ? { v: limit.v, ...(limit.guess ? { guess: true as const } : {}) } : undefined;
  const visual: PairsVisual = {
    kind: "pairs", title: titleOf(measure, readingName(k, d.view.kind === "laptop")), sub: m.what, unit: MEASURES[measure].unit, was: "Before", now: "After", ...(of ? { of } : {}),
    rows: rows.map(({ name, was, now }, i) => ({ name, was, now, ...(i ? {} : { lead: true as const }) })),
    ...(rows.some((r) => r.use === "gaming") ? { note: "The games weren't the same before and after, so some of the difference may be theirs." } : {}),
    open: m.open ?? appLink({ kind: "logs", from: Math.round(m.at - SPAN), to: Math.round(Math.min(d.now, m.from + SPAN)), part: LOGS_PART[k], at: Math.round(m.at) }),
  };
  const noise = MEASURES[measure].unit === "temp" ? `${WARMING_MIN_DIFF}°C` : measure === "memory" ? `${MEASURE_NOISE.memPoints} points` : null;
  return { visual, says: `${visualText(visual, d)}\nEach figure is what it read most of the time, from ${same ? "the same game in up to a month on each side" : `${hours(before.length)} of readings in the week before and ${hours(after.length)} after`}.${noise ? ` A difference under ${noise} is no clear change.` : ""}` };
}

export const beforeAfter: VisualKind = {
  what: "before_after",
  answers: "Did cleaning the dust help? Is it cooler since the new fan curve? Did turning that off free memory? (Only for one thing that happened at a known time. For a game against an earlier sitting, use game_session.)",
  takes: "change_id: a change Rig made; or at: when the person did something themselves. Leave both out only when they mean cleaning the dust out, for the last time they told Rig they did. For anything else with no known time, ask them when it was. measure: temperature, usage, fans, memory, drive or motherboard. Default memory for a change that stops things running, else temperature. part: cpu or gpu, for temperature and usage.",
  build,
};
