import { useMemo } from "react";
import { formatTemp, headroom, runsHot, standing, tempZones, usualRange, type Part, type RangePart, type Standing, type TempUnit, type UsualRange, type ZoneId } from "@rig/core";
import { useAppSelector, useTempUnit } from "../state";
import { ReadFailed, useHistory, useHistoryRead } from "../reads";
import { dateText } from "../dateText";

/** The parts whose history Rig keeps, so a page can say where they usually sit. */
export const rangePart = (id: string): RangePart | null => (id === "gpu" || id === "cpu" ? id : null);

const zoneWords: Record<ZoneId, string> = { cool: "Cool", normal: "Normal", warm: "Warm", near: "Near the limit" };

/** "today", "yesterday" or the weekday, for when this week's hottest moment was. */
function dayWord(t: number, now = new Date()) {
  const d = new Date(t), y = new Date(now);
  y.setDate(y.getDate() - 1);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  return same(d, now) ? "today" : same(d, y) ? "yesterday" : dateText(d, { weekday: "long" });
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * What a part's limit means, as a sentence: as fact when it's the maker's figure, as a guess when it's only usual for cards like
 * it (limitGuess is set for graphics cards alone). A card's own figure is the hottest it's made to run (`card`).
 */
export const slowsAt = (limit: string, guess = false, card = false) => (card && !guess ? `It's made to run up to ${limit}.` : guess ? `Cards like it usually slow down near ${limit}.` : `It slows itself down from ${limit}.`);

/** The headline and the line under it: how the temperature now compares with where this part usually sits. */
export function rangeWords(s: Standing, temp: number, limit: number, r: UsualRange | null, unit: TempUnit, guess = false, card = false): { title: string; sub: string } {
  const t = (c: number) => formatTemp(c, unit);
  const span = (lo: number, hi: number) => (lo === hi ? t(lo) : `${formatTemp(lo, unit, { mark: "none" })} to ${t(hi)}`);
  const games = r?.gaming ?? false;
  const b = r?.busy, rest = r?.resting;
  const inGames = games ? "in games" : "when it's busy";
  const both = rest && b ? `It usually rests at ${span(rest.low, rest.high)} and sits at ${span(b.low, b.high)} ${inGames}.` : "";
  switch (s) {
    case "over": return { title: "Over its limit", sub: guess ? slowsAt(t(limit), true) : card ? `It's made to run up to ${t(limit)}, so it slows itself down to cool off.` : `It slows itself down from ${t(limit)} to cool off.` };
    case "near": return { title: "Near its limit", sub: slowsAt(t(limit), guess, card) };
    case "above": return { title: `Warmer than usual ${games ? "for a game" : "when busy"}`, sub: `It usually sits at ${span(b!.low, b!.high)} ${inGames}.` };
    case "busy": return { title: games ? "Normal for a game" : "Normal for heavy work", sub: `Where it usually sits ${inGames}: ${span(b!.low, b!.high)}.` };
    case "resting": return { title: "Its usual resting temperature", sub: both || `It usually rests at ${span(rest!.low, rest!.high)}.` };
    case "below": return { title: "Cooler than it usually rests", sub: both || `It usually rests at ${span(rest!.low, rest!.high)}.` };
    case "between": return { title: games ? "Between resting and gaming" : "Between resting and busy", sub: both };
    default: {
      const z = tempZones(limit).find((x) => temp < x.to)?.id ?? "near";
      return { title: guess && z === "near" ? zoneWords.warm : zoneWords[z], sub: "Rig shows where it usually sits once it has a few hours of readings." };
    }
  }
}

/** Where a part usually sits this week, read once from the week's history: its usual ranges, its standing now, its room. */
export function useTempRange(id: RangePart | null, temp: number | undefined, limit: number | undefined, guess?: boolean) {
  const history = useHistory("7d");
  const range = useMemo(() => (id && history?.length ? usualRange(history, id) : null), [history, id]);
  if (!id || temp == null || !limit) return null;
  return { range, standing: standing(temp, limit, range, guess), room: headroom(temp, limit, range)! };
}

/** When this week's hottest moment was, as "Wednesday in Cyberpunk 2077". */
export const whenText = (at: number, game?: string | null) => `${cap(dayWord(at))}${game ? ` in ${game}` : ""}`;

/** How warm a part got this week and where it usually sits, a line each. Before Rig knows, the one line that says so. */
export function WeekTemps({ part, id }: { part: Part & { temp: number; limit: number }; id: RangePart }) {
  const unit = useTempUnit(), { temp, limit } = part, { range, standing: s, room } = useTempRange(id, temp, limit, part.limitGuess)!, week = useHistoryRead("7d").read;
  const kind = useAppSelector((c) => c.pc.kind), t = (c: number) => formatTemp(c, unit), deg = (c: number) => formatTemp(Math.abs(c), unit, { delta: true, mark: "degree" }), peak = range?.peak;
  // A processor at its limit under load, as it's built to run, isn't hot, as Home and Logs say.
  const isHot = (c: number, load?: number | null) => runsHot(c, limit, { guess: part.limitGuess, ...(id === "cpu" ? { cpu: part.name, kind, load } : {}) });
  // A highest at or past the limit says so in words, as Logs does, not by its red alone.
  const pastBy = (c: number) => (part.limitGuess ? "" : Math.round(c - limit) > 0 ? `, ${deg(Math.round(c - limit))} past its limit` : Math.round(c - limit) === 0 ? ", at its limit" : "");
  const span = (r: { low: number; high: number }) => (Math.round(r.low) === Math.round(r.high) ? t(r.low) : `${formatTemp(r.low, unit, { mark: "none" })} to ${t(r.high)}`);
  const rows: [string, string, boolean?][] = !range ? [] : [
    ...(peak ? [["Hottest", `${t(peak.temp)}${peak.at ? `, ${dayWord(peak.at)}` : ""}${pastBy(peak.temp)}`, isHot(peak.temp, peak.load)] as [string, string, boolean]] : []),
    ...(range.busy ? [[range.gaming ? "Usual in games" : "Usual when busy", `${span(range.busy)}${room.typical != null && room.typical > 0 ? `, ${deg(room.typical)} to spare` : ""}`] as [string, string]] : []),
    ...(range.resting ? [["Usual at rest", span(range.resting)] as [string, string]] : []),
  ];
  const words = rangeWords(s, temp, limit, range, unit, part.limitGuess, id === "gpu");
  return (
    <section className="pf-range" aria-label="Temperature this week">
      <div className="sp-h"><h2>Temperature this week</h2></div>
      {rows.length ? <dl className="ps-rows">{rows.map(([k, v, look]) => <div key={k} className={`ps-row${look ? " is-look" : ""}`}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : week.state !== "failed" && <p className="muted pf-none">{words.sub}</p>}
      <ReadFailed read={week} what="this week's history" />
    </section>
  );
}
