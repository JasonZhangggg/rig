import { useMemo, type CSSProperties } from "react";
import { formatTemp, headroom, runsHot, standing, tempZones, usualRange, type Part, type RangePart, type Standing, type TempUnit, type UsualRange, type ZoneId } from "@rig/core";
import { useActions, useAppSelector, useTempUnit } from "../state";
import { ReadFailed, useHistory, useHistoryRead } from "../reads";
import { dateText } from "../dateText";
import { lastOnly } from "../heatWords";
import { useMarks, useTip, type TipContent } from "../components/Tip";

/** The parts whose history Rig keeps, so a ribbon can show where they usually sit. */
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

/** "22° to spare at its hottest", "2° over its limit now": the part's room before it slows itself down, in a few words. */
export function roomText(room: { degrees: number; from: string }, unit: TempUnit, guess?: boolean) {
  const deg = formatTemp(Math.abs(room.degrees), unit, { delta: true, mark: "degree" });
  return `${deg} ${room.degrees < 0 ? (guess ? "over the usual limit" : "over its limit") : "to spare"}${room.from === "week" ? " at its hottest" : " now"}`;
}

/** When this week's hottest moment was, as "Wednesday in Cyberpunk 2077". */
export const whenText = (at: number, game?: string | null) => `${cap(dayWord(at))}${game ? ` in ${game}` : ""}`;

/**
 * A part's temperature on one ribbon from cool to its limit: the plain zones, where it usually sits at rest and in
 * games over the last week, and where it is now. The reading itself and the room it has are the page's figures above;
 * this is the picture of them, with the week's hottest and usual ranges one line each under it.
 */
export function TempRange({ part, id }: { part: Part & { temp: number; limit: number }; id: RangePart }) {
  const unit = useTempUnit();
  const tip = useTip();
  const { set, go } = useActions();
  const { temp, limit } = part;
  const { range, standing: s, room } = useTempRange(id, temp, limit, part.limitGuess)!;
  const week = useHistoryRead("7d").read;
  const t = (c: number) => formatTemp(c, unit);
  const deg = (c: number) => formatTemp(Math.abs(c), unit, { delta: true, mark: "degree" });
  const kind = useAppSelector((c) => c.pc.kind);
  // A processor at its limit under load, as it's built to run, isn't hot, as Home and Logs say.
  const isHot = (c: number, load?: number | null) => runsHot(c, limit, { guess: part.limitGuess, ...(id === "cpu" ? { cpu: part.name, kind, load } : {}) });
  // Once readings stop, the mark stays where the last one was and says so.
  const last = useAppSelector((c) => lastOnly(c.pc), Object.is);
  const hot = !last && isHot(temp, part.load);
  const peak = range?.peak;
  const keyed = !!range && !!(range.busy || range.resting || peak);
  const words = rangeWords(s, temp, limit, range, unit, part.limitGuess, id === "gpu");
  // A highest at or past the limit says so in words, as Logs does, not by its red alone.
  const pastBy = (c: number) => (part.limitGuess ? "" : Math.round(c - limit) > 0 ? `, ${deg(Math.round(c - limit))} past its limit` : Math.round(c - limit) === 0 ? ", at its limit" : "");

  // The ribbon runs from a little under the coolest thing on it to a little past the limit, so the zone past it shows.
  const coolest = Math.min(35, range?.resting?.low ?? 99, temp);
  const lo = Math.floor((coolest - 5) / 10) * 10 - 5;
  const hi = Math.max(limit + 8, Math.ceil(Math.max(temp, peak?.temp ?? 0)) + 3);
  const at = (c: number) => `${((Math.min(hi, Math.max(lo, c)) - lo) / (hi - lo)) * 100}%`;
  const width = (a: number, b: number) => `${((Math.min(hi, b) - Math.max(lo, a)) / (hi - lo)) * 100}%`;
  const zones = tempZones(limit, lo).map((z) => (z.id === "near" ? { ...z, to: hi } : z));

  const nowLeft = at(temp);
  // Now glides as readings land, so it moves by transform: the pin across the ribbon, the mark across the track.
  const nowX = ((Math.min(hi, Math.max(lo, temp)) - lo) / (hi - lo)) * 100;
  const span = (lo: number, hi: number) => (Math.round(lo) === Math.round(hi) ? t(lo) : `${formatTemp(lo, unit, { mark: "none" })} to ${t(hi)}`);
  const one = (name: string, value: string, more: Omit<TipContent, "rows"> = {}, side?: "below") => tip.on({ rows: [{ name, value }], ...more }, side);
  // Zone names sit under the track, so their card opens below them and leaves the track and its ticks in view.
  const zoneTip = (z: (typeof zones)[number]) =>
    z.id === "cool" ? one(zoneWords.cool, `Under ${t(z.to)}`, {}, "below") : one(zoneWords[z.id], span(z.from, z.id === "near" ? limit : z.to), {}, "below");
  // The marks on the track, one Tab stop: the arrow keys step through them and the card reads the one they're on.
  const marks: { cls: string; style: CSSProperties; tip: TipContent }[] = [
    ...(range?.resting ? [{ cls: "trange-band rest", style: { left: at(range.resting.low), width: width(range.resting.low, Math.max(range.resting.high, range.resting.low + 1)) },
      tip: { rows: [{ name: "Usual at rest", value: span(range.resting.low, range.resting.high) }] } }] : []),
    ...(range?.busy ? [{ cls: "trange-band busy", style: { left: at(range.busy.low), width: width(range.busy.low, Math.max(range.busy.high, range.busy.low + 1)) },
      tip: { rows: [{ name: range.gaming ? "Usual in games" : "Usual when busy", value: span(range.busy.low, range.busy.high) }] } }] : []),
    { cls: "trange-past", style: { left: at(limit), width: width(limit, hi) }, tip: { rows: [{ name: "Limit", value: t(limit) }], note: part.limitGuess ? "Cards like it usually slow down near here." : id === "gpu" ? "The hottest it's made to run." : "It slows itself down from here." } },
    ...(peak ? [{ cls: `trange-peak${isHot(peak.temp, peak.load) ? " is-hot" : ""}`, style: { left: at(peak.temp) },
      tip: { rows: [{ name: "Hottest this week", value: t(peak.temp) }], ...(peak.at ? { title: cap(dayWord(peak.at)) } : {}) } }] : []),
    { cls: "trange-mark", style: { "--x": nowX } as CSSProperties, tip: { rows: [{ name: last ? "At the last reading" : "Now", value: t(temp) }] } },
  ];
  const marked = useMarks({ n: marks.length, tip: (k) => marks[k].tip });
  const label = [
    `${last ? "At the last reading" : "Now"} ${t(temp)}.`,
    range?.busy && `Usually ${t(range.busy.low)} to ${t(range.busy.high)} ${range.gaming ? "in games" : "when busy"}.`,
    range?.resting && `Usually ${t(range.resting.low)} to ${t(range.resting.high)} at rest.`,
    slowsAt(t(limit), part.limitGuess, id === "gpu"),
  ].filter(Boolean).join(" ");

  return (
    <section className={`trange${hot ? " is-hot" : ""}`} aria-label="Temperature">
      {/* Before Rig knows where it usually sits, the one line that says so. */}
      {!keyed && week.state !== "failed" && words.sub && <p className="trange-sub">{words.sub}</p>}

      <div className="trange-ribbon" role="img" aria-label={label} {...marked.groupProps}>
        <div className="trange-pin" style={{ transform: `translateX(${nowLeft})` }} aria-hidden="true"><span>{last ? "Last reading" : "Now"}</span></div>
        <div className="trange-track" aria-hidden="true">
          {marks.map((m, k) => <i key={m.cls} className={m.cls} style={m.style} {...marked.mark(k)} />)}
        </div>
        {/* The zone words say what each stretch means, so the scale names only its two ends and the limit. */}
        <div className="trange-ticks" aria-hidden="true">
          <span className="is-lo">{formatTemp(lo, unit, { mark: "degree" })}</span>
          <span className="is-limit" style={{ left: at(limit) }}>{formatTemp(limit, unit, { mark: "degree" })}</span>
          <span className="is-hi">{formatTemp(hi, unit, { mark: "degree" })}</span>
        </div>
        <div className="trange-zones" aria-hidden="true">
          {zones.map((z) => <span key={z.id} className={`trange-zone ${z.id}`} style={{ left: at(z.from), width: width(z.from, z.to) }} {...zoneTip(z)}>{zoneWords[z.id]}</span>)}
        </div>
        {tip.node}
        {marked.node}
      </div>

      {range && keyed && (
        <dl className="trange-key">
          {peak && <div><dt><i className={`peak${isHot(peak.temp, peak.load) ? " is-hot" : ""}`} />Hottest this week</dt><dd>{t(peak.temp)}{peak.at ? `, ${dayWord(peak.at)}` : ""}{pastBy(peak.temp)}</dd></div>}
          {range.busy && <div><dt><i className="busy" />{range.gaming ? "Usual in games" : "Usual when busy"}</dt><dd>{formatTemp(range.busy.low, unit, { mark: "none" })} to {t(range.busy.high)}{room.typical != null && room.typical > 0 ? `, ${deg(room.typical)} to spare` : ""}</dd></div>}
          {range.resting && <div><dt><i className="rest" />Usual at rest</dt><dd>{formatTemp(range.resting.low, unit, { mark: "none" })} to {t(range.resting.high)}</dd></div>}
        </dl>
      )}
      <ReadFailed read={week} what="this week's history" />
      {/* The way to the part's readings over the day, on Logs. */}
      <button type="button" className="f-link trange-history" onClick={() => { set({ logsAt: { part: id, span: "day" } }); go("logs"); }}>See history<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg></button>
    </section>
  );
}
