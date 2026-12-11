import type { CSSProperties } from "react";
import type { EveningDay, PlayFrom } from "@rig/core";
import { weekday } from "./parts";
import { Key, WarmMark, hourLabel, ranFor, spoken, useWeek, type Evening } from "./sittings";

/*
 * The face, in its viewBox of 100, is a clock, so a sitting sits where the hand was while it ran. Evenings use a 12-hour
 * face: 6 PM at the bottom, 9 PM at the left, 12 AM at the top, and the small hours down the right back to 6 AM. The
 * whole day uses a 24-hour face: 12 AM at the top, 6 AM at the right, 12 PM at the bottom and 6 PM at the left.
 */
const C = 50, R = 40;
/** A sitting's stroke, a background task's, and the free face between two sittings that touch, in viewBox units. */
const THICK = 9, THIN = 2.5, PAD = 1.2;
const point = (a: number, r: number) => `${(C + r * Math.sin(a)).toFixed(2)} ${(C - r * Math.cos(a)).toFixed(2)}`;

/** The hours a face goes round in: 12 for the evening, 24 for the whole day. */
const periodOf = (opens: PlayFrom) => (opens === 18 ? 12 : 24);

/** The angle of an hour after the day opened, clockwise from the top. Kept inside the day, which ends at 6 AM. */
const angleOf = (opens: PlayFrom, h: number) => ((opens + Math.min(30 - opens, Math.max(0, h))) / periodOf(opens)) * 2 * Math.PI;

/**
 * The arc of the ring from one hour to another, drawn short of each end by half its round cap so it covers exactly the
 * time it ran. Shorter than its own cap, it's a dot at its middle. Returns the path and where it ends, for a hot cap.
 */
function arcOf(opens: PlayFrom, from: number, to: number, width: number): { d: string; end: number; dot: boolean } {
  const inset = (width / 2 + PAD / 2) / R;
  let a = angleOf(opens, from) + inset, b = angleOf(opens, to) - inset;
  const dot = b - a < 0.002;
  if (dot) a = b = (angleOf(opens, from) + angleOf(opens, to)) / 2;
  b = Math.min(b, a + 2 * Math.PI - 0.01);
  return { d: `M${point(a, R)} A${R} ${R} 0 ${b - a > Math.PI ? 1 : 0} 1 ${dot ? point(a + 0.002, R) : point(b, R)}`, end: b, dot };
}

const hourFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric" });

/**
 * The four hours a face names, top, right, bottom and left, each as the day reaches it: "12 AM", "3 AM", "6 PM", "9 PM".
 * Each comes as its lines: the sides stack the hour over its AM or PM, so they stay narrow beside the figure.
 */
function quarters(opens: PlayFrom): { side: "n" | "e" | "s" | "w"; lines: string[] }[] {
  const p = periodOf(opens);
  return (["n", "e", "s", "w"] as const).map((side, q) => {
    // The hour at that place in the day's own run, from when it opens to 6 AM the next morning.
    const h = opens + ((((q * (p / 4) - opens) % p) + p) % p);
    if (side === "n" || side === "s") return { side, lines: [hourLabel(h)] };
    // "6 PM" as "6" over "PM"; a 24-hour clock's "18" stays one line, and a period said first stays first.
    const parts = hourFmt.formatToParts(new Date(2000, 0, 1, h % 24));
    const period = parts.findIndex((x) => x.type === "dayPeriod");
    if (period < 0) return { side, lines: [hourLabel(h)] };
    const hour = parts.findIndex((x) => x.type === "hour");
    const cut = period < hour ? period + 1 : period;
    return { side, lines: [parts.slice(0, cut), parts.slice(cut)].map((l) => l.map((x) => x.value).join("").trim()).filter(Boolean) };
  });
}

/**
 * Each hour's tick inside the ring: a line at the top and bottom, shorter at the sides, a dot at the rest. A face that
 * names its quarters leaves out the ticks where the names go.
 */
function ticks(opens: PlayFrom, named: boolean) {
  const p = periodOf(opens);
  return Array.from({ length: p }, (_, h) => {
    const off = Math.min(h % (p / 4), p / 4 - (h % (p / 4)));
    if (named && off < p / 12) return null;
    const a = (h / p) * 2 * Math.PI, long = h % (p / 2) === 0, mid = h % (p / 4) === 0;
    return long || mid
      ? <path key={h} className={long ? "major" : undefined} d={`M${point(a, long ? 27 : 28.5)} L${point(a, 31.5)}`} />
      : <circle key={h} cx={C + 30.5 * Math.sin(a)} cy={C - 30.5 * Math.cos(a)} r={0.9} />;
  });
}

/** A day's hours for the middle of its dial: the figure, then its unit small. */
const fig = (h: number) => {
  const [n, unit] = ranFor(h).split(" ");
  return <span><b>{n}</b><small>{unit === "min" ? " min" : " h"}</small></span>;
};

/** Under the day, what took it: its longest game and how many more, or the background tasks alone. */
function What({ e }: { e: Evening }) {
  const by = new Map<string, number>();
  for (const x of e.sittings) if (x.tone !== "background") by.set(x.name, (by.get(x.name) ?? 0) + x.s.hours);
  const names = [...by].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  return (
    <span className="evd-what" aria-hidden="true">
      <span>{names[0] ?? "Background tasks"}</span>
      {names.length > 1 && <span> +{names.length - 1}</span>}
    </span>
  );
}

/**
 * A dial a day, seven in a row: every sitting is an arc on the clock where it ran, the hours played in the middle, the
 * day under it. A sitting that ran hot ends in amber and its dial says so. The first dial names its quarter hours, so the
 * way the faces run reads without a key.
 */
export function Dials({ days, opens, grow }: { days: EveningDay[]; opens: PlayFrom; grow: boolean }) {
  const { games, top, evenings, background, mark, marks, label } = useWeek(days, opens, "var(--hi)");
  const named = quarters(opens);
  const plain = ticks(opens, false), bare = ticks(opens, true);

  return (
    <div className={`evd${grow ? " grow" : ""}`} style={{ "--n": days.length, "--half": Math.ceil(days.length / 2) } as CSSProperties}>
      <ul className="evd-dials" aria-label={label} {...marks.groupProps}>
        {evenings.map((e, i) => {
          const hot = e.sittings.some((x) => x.hot && x.tone !== "background");
          const played = e.sittings.some((x) => x.tone !== "background");
          return (
            <li key={e.day} className={`evd-dial${e.today ? " today" : ""}${e.sittings.length ? "" : " none"}${i ? "" : " named"}`} style={{ "--i": i } as CSSProperties}>
              <span className="evd-face">
                <svg viewBox="0 0 100 100" aria-hidden="true">
                  <circle className="evd-track" cx={C} cy={C} r={R} />
                  <g className="evd-ticks">{i ? plain : bare}</g>
                  <g className="evd-sits">
                    {e.sittings.map((x, k) => {
                      const { d, end, dot } = arcOf(opens, x.s.start, x.s.start + x.s.hours, x.tone === "background" ? THIN : THICK);
                      return (
                        <g key={x.from} className={`evd-sit ${x.tone}`} {...mark(i, k)}>
                          <path className="evd-hit" d={d} />
                          <path className="evd-arc" d={d} />
                          {x.hot && <circle className="evd-cap" cx={C + R * Math.sin(end)} cy={C - R * Math.cos(end)} r={dot ? THICK * 0.3 : THICK / 2} />}
                        </g>
                      );
                    })}
                  </g>
                </svg>
                {!i && named.map(({ side, lines }) => <span key={side} className={`evd-q ${side}`} aria-hidden="true">{lines.map((l) => <span key={l}>{l}</span>)}</span>)}
                {played && <span className="evd-mid" aria-hidden="true">{fig(e.played)}</span>}
                {e.sittings.map((x) => <span key={x.from} className="sr-only">{spoken(x)}</span>)}
              </span>
              <span className="evd-day">{e.today ? "Today" : weekday(e.day)}</span>
              {played && <span className="evd-sum" aria-hidden="true">{ranFor(e.played)}</span>}
              {e.sittings.length > 0 && <What e={e} />}
              <span className="evd-note">{e.sittings.length ? (hot ? <span className="evd-hot"><WarmMark />ran hot</span> : null) : (e.today ? "Nothing yet" : "Nothing ran")}</span>
            </li>
          );
        })}
      </ul>
      <Key games={games} top={top} background={background} />
      {marks.node}
    </div>
  );
}
