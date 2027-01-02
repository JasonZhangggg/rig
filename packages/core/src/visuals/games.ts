// "Which game runs hottest?" and "What do I play most?": the games Rig saw, side by side.

import { appLink } from "../appLink";
import { gameLibrary } from "../games";
import { insightContext } from "../insights";
import { none, timeOf, type Built, type VisualData, type VisualInput, type VisualKind } from "./data";
import { noGame } from "./game";
import { readingName } from "./readings";
import type { BarsVisual } from "./types";
import { day, figure, visualText } from "./words";

/** More rows than this is a list to read, not a picture. */
const ROWS = 8;
const tenth = (h: number) => Math.round(h * 10) / 10;

async function build(input: VisualInput, d: VisualData): Promise<Built> {
  const all = await d.history("30d"), from = timeOf(input.from), points = from === undefined ? all : all.filter((p) => p.t >= from);
  const lib = gameLibrary(points, insightContext(d.view, d.now));
  if (!lib.games.length) return from === undefined || !all.length ? noGame(d, points, [], "") : none(points.length ? `Rig didn't see a game running since ${day(from, d)}.` : `Rig has no readings since ${day(from, d)}.`, "Leave from out for the last 30 days.");
  const heat = input.of === "heat", guess = lib.limitGuess ? { guess: true as const } : {};
  const rows: BarsVisual["rows"] = heat
    ? lib.games.flatMap((g) => (g.peak == null ? [] : [{
      name: g.name, v: g.peak, of: lib.limit, ...guess, ...(g.typical == null ? {} : { usual: g.typical }),
      ...(g.peak >= lib.limit && g.notes.some((n) => n.kind === "near-limit") ? { look: true as const } : {}),
    }])).sort((a, b) => b.v - a.v)
    : lib.games.flatMap((g) => (tenth(g.hours) > 0 ? [{ name: g.name, v: tenth(g.hours) }] : []));
  if (!rows.length) return none(heat ? "Rig saw which games were played, but has no temperatures from them." : "Rig saw a game running, but for less than a few minutes.");
  const left = rows.length - ROWS, part = readingName(lib.subject, d.view.kind === "laptop");
  const visual: BarsVisual = {
    kind: "bars", title: heat ? `${part} at its hottest, by game` : "Hours played, by game", span: { from: points[0].t, to: d.now }, unit: heat ? "temp" : "hours",
    rows: rows.slice(0, ROWS).map((r, i) => (i ? r : { ...r, lead: true as const })),
    ...(left > 0 ? { note: `${left} more ${left === 1 ? "game" : "games"} ${heat ? "ran cooler" : "played less"}.` } : {}),
    open: appLink({ kind: "page", page: "games" }),
  };
  return { visual, says: `${visualText(visual, d)}${heat ? "" : `\nEvery game together: ${figure(tenth(lib.hours), "hours")}.`}` };
}

export const games: VisualKind = {
  what: "games",
  answers: "Which game runs hottest? What do I play most? (Games against each other. For one game, use game_session; for hours day by day, use days.)",
  fields: ["of", "from"],
  takes: "of: heat (how hot the graphics card got in each, or the processor without one, against its limit; heat isn't load) or hours (the default). from: a start within the last 30 days; leave out for all 30.",
  build,
};
