// "What were my temperatures last night?": readings over any stretch, with what Windows and Rig logged in it.

import { appLink, stretchWords } from "../appLink";
import { HISTORY_WINDOW_MS, type HistoryKey } from "../model";
import { eventTitle, limitsOf, type PCEvent } from "../recordings";
import { none, textOf, timeOf, type Built, type VisualData, type VisualInput, type VisualKind } from "./data";
import { incidentOf } from "./incidentRef";
import { MEASURES, gapsIn, isMeasure, lineOf, peakOf, readStretch, readingName, thin } from "./readings";
import type { LinesVisual } from "./types";
import { weightOf } from "./weight";
import { visualText } from "./words";

const DAY = 864e5;
/** What's drawn around a crash. */
const BEFORE_CRASH = 2 * 36e5, AFTER_CRASH = 10 * 6e4;
/** What's worth a mark on the readings: trouble, never an install or a sleep. */
const TROUBLE: readonly PCEvent["kind"][] = ["crash", "driver", "hardware", "shutdown", "disk"];
/** More marks than this hide the lines. */
const MARKS = 3;

/** The part each measure's readings are on, for opening Logs on its charts. */
const PART = { temperature: undefined, usage: undefined, fans: "fans", memory: "ram", drive: "ssd", motherboard: "motherboard" } as const;
const CHIP = { cpu: 0, gpu: 1 } as const;

async function build(input: VisualInput, d: VisualData): Promise<Built> {
  const ref = textOf(input.incident), crash = ref ? incidentOf(ref, d) : undefined;
  if (crash && ("none" in crash || "visual" in crash)) return crash;
  const to = Math.min(crash ? crash.event.t + AFTER_CRASH : timeOf(input.to) ?? d.now, d.now), from = crash ? crash.event.t - BEFORE_CRASH : timeOf(input.from) ?? to - DAY;
  if (from >= to) return none("That time hasn't happened yet.", "from must be before to, and both in the past.");
  if (to - from > 30 * DAY) return none("Rig keeps readings for 30 days, so it can't show a longer stretch.", "Ask for at most 30 days.");
  const span = { from, to }, measure = isMeasure(input.measure) ? input.measure : "temperature";
  const range = d.now - from <= DAY ? "24h" : d.now - from <= 7 * DAY ? "7d" : "30d";
  const read = await readStretch(d, span, await d.history(range)), { points } = read;
  const words = stretchWords(from, to, d.timeZone, d.now);
  if (points.length < 2) return none(`Rig has no readings from ${words}: neither Rig nor its background recorder was running then, or the PC was off.`);
  const all: readonly HistoryKey[] = MEASURES[measure].keys, one = all.length > 1 && (input.part === "cpu" || input.part === "gpu") ? CHIP[input.part] : undefined;
  const keys = (one !== undefined ? all.slice(one, one + 1) : [...all]).filter((k) => points.some((p) => p[k] != null));
  if (!keys.length) return none(`Rig has readings from ${words}, but none of ${measure}.`);
  const lead = keys[keys.length - 1], laptop = d.view.kind === "laptop", limits = limitsOf(d.view);
  const limit = lead === "gpu" ? { v: limits.gpu, guess: limits.gpuGuess } : lead === "cpu" ? { v: limits.cpu, guess: limits.cpuGuess } : undefined;
  // The worst of them: a blue screen keeps its mark however many apps crashed after it.
  const trouble = d.events.filter((e) => TROUBLE.includes(e.kind) && e.t >= from && e.t <= to), unmarked = trouble.length - MARKS;
  const marks = [...trouble].sort((a, b) => weightOf(b) - weightOf(a)).slice(0, MARKS).sort((a, b) => a.t - b.t).map((e) => ({ t: e.t, label: eventTitle(e) }));
  const peak = peakOf(points, lead), gaps = to - from <= 2 * DAY ? gapsIn(points, span) : [];
  const part = one !== undefined ? textOf(input.part) : PART[measure];
  const visual: LinesVisual = {
    kind: "lines", title: TITLE[measure], span, unit: MEASURES[measure].unit, lines: keys.map((k) => lineOf(read, k, readingName(k, laptop), k === lead)), points: thin(read, keys),
    ...(limit?.v ? { limit: { v: limit.v, ...(limit.guess ? { guess: true as const } : {}) } } : {}),
    ...(peak ? { peak } : {}), ...(marks.length ? { marks } : {}), ...(gaps.length ? { gaps } : {}),
    ...(unmarked > 0 ? { note: `${unmarked} more ${unmarked === 1 ? "problem was" : "problems were"} logged in this time.` } : {}),
    open: appLink({ kind: "logs", from: Math.round(from), to: Math.round(Math.max(to, from + HISTORY_WINDOW_MS)), ...(part ? { part } : {}) }),
  };
  return { visual, says: visualText(visual, d) };
}
const TITLE = { temperature: "Temperatures", usage: "How hard it worked", fans: "Fastest fan", memory: "Memory in use", drive: "Drive temperature", motherboard: "Motherboard temperature" } as const;

export const readings: VisualKind = {
  what: "readings",
  answers: "What were my temperatures last night? Was the PC busy this morning? What did the readings look like before it crashed? (When no game is named. To ask how hot something got on a day, too.)",
  takes: "from, to: the stretch, anywhere in the last 30 days, which is as far back as Rig keeps readings. Leave both out for the last 24 hours. incident: the ref of a crash or shutdown instead, for the 2 hours before it. measure: temperature (default), usage, fans, memory, drive (its temperature) or motherboard. part: cpu or gpu for one of them alone. Crashes and driver resets in the stretch are marked by themselves.",
  build,
};
