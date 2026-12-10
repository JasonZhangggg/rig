import type { CSSProperties } from "react";
import type { EveningDay, EveningSession, SessionKind, WeekEvenings } from "@rig/core";
import { useMarks, type TipContent } from "../../components/Tip";
import { CardHead, EmptyNote, clockSpan, hours, longWeekday, useBox, useGrowOnce, useLeads, weekday } from "./parts";

export type EveningsStyle = "pills" | "thin";

export interface EveningsOptions {
  style?: EveningsStyle;
  days?: number;
  background?: boolean;
  total?: boolean;
  /** A small tile: the hours in all and the games that took them. */
  compact?: boolean;
}

/** The axis shows at least six hours after 6 PM and stretches to the latest session, up to 6 AM. */
const MIN_HOURS = 6;
const MAX_HOURS = 12;

const kindText: Record<SessionKind, string> = { played: "", hot: ", ran hot", background: ", background task" };

const hourFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric" });
const sixPm = hourFmt.format(new Date(2000, 0, 1, 18));
/** The fewest pixels between two named hours on the axis, room for "6 PM" beside the next, and the steps between named hours. */
const TICK_PX = 44;
const TICK_STEPS = [1, 2, 3, 6];

/** An hour of the evening for the axis: "6 PM" where it starts, then the bare hour. */
const clock = (h: number) => (h === 18 ? sixPm : hourFmt.formatToParts(new Date(2000, 0, 1, h % 24)).find((x) => x.type === "hour")?.value ?? "");

/** A game's initials ("BG" for Baldur's Gate 3), so the badge stays two letters at most. */
export const initials = (game: string) => game.split(/[\s-]+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

const whatRan = (s: EveningSession) => s.game ?? (s.kind === "background" ? "Background task" : "Busy");
const said = (s: EveningSession) => (s.kind === "background" && !s.game ? "" : kindText[s.kind]);
/** How long a session ran, in minutes under an hour so a short one never reads "0 h". */
const ranFor = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${hours(h)} h`);
/** The same, short enough for a pill: tenths of an hour, and minutes only where a tenth would round to "0 h". */
const shortFor = (h: number) => (h < 0.1 ? `${Math.max(1, Math.round(h * 60))} min` : `${hours(h)} h`);

/** A session's card: the evening and its hours in words, then what ran in its hue and for how long. */
const sessionTip = (s: EveningSession, day: number, hue: string): TipContent => ({
  title: `${longWeekday(day)}, ${clockSpan(s.from, s.from + s.hours * 3_600_000)}`,
  rows: [{ name: whatRan(s), value: ranFor(s.hours), color: hue ? `var(--${hue})` : "var(--text-3)" }],
  note: s.kind === "hot" ? "Ran hot" : undefined,
});

/** The week's three most played games each keep a grey, darkest first; the rest share a pale one. */
const HUES = ["game-a", "game-b", "game-c"] as const;
const MORE = "game-more";
/** A background task shorter than this is left off the chart: a few minutes of an update isn't worth a mark. */
const SLIVER = 1 / 3;

interface Played { name: string; hours: number; hue: string }

/** What was played over the days shown, games most played first with their hues, then any busy stretch with no game. */
function playedOf(days: readonly EveningDay[]): Played[] {
  const games = new Map<string, number>(), busy = new Map<string, number>();
  for (const s of days.flatMap((d) => d.sessions)) {
    if (s.kind === "background") continue;
    const by = s.game ? games : busy;
    by.set(whatRan(s), (by.get(whatRan(s)) ?? 0) + s.hours);
  }
  const ranked = [...games].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return [...ranked.map(([name, h], i) => ({ name, hours: h, hue: HUES[i] ?? MORE })), ...[...busy].map(([name, h]) => ({ name, hours: h, hue: MORE }))];
}

/** A session's hue class: its game's, or none for a background task, which is drawn quiet. */
const hueOf = (s: EveningSession, played: readonly Played[]) => (s.kind === "background" ? "" : (played.find((p) => p.name === whatRan(s))?.hue ?? MORE));

/** How much free evening lies on each side of a session, in hours, that a thin bar's name may run into. */
type Room = { side: "before" | "after"; hours: number };
/** `after`: the free hours between a session's end and the next one, or the end of the evening. */
type MarkProps = { s: EveningSession; axis: number; mark: ReturnType<ReturnType<typeof useMarks>["mark"]>; room: Room; hue: string; after: number };

/**
 * The free stretch each session's name may take beyond its bar: the gap on its roomier side, up to the next session or
 * the edge of the evening, halved where the neighbour wants the same gap.
 */
function roomsOf(sessions: readonly EveningSession[], axis: number): Room[] {
  const ends = sessions.map((s) => s.start + s.hours);
  const gapBefore = sessions.map((s, i) => Math.max(0, s.start - (i ? ends[i - 1] : 0)));
  const gapAfter = sessions.map((_, i) => Math.max(0, (i < sessions.length - 1 ? sessions[i + 1].start : axis) - ends[i]));
  const sides = sessions.map((_, i): Room["side"] => (gapAfter[i] >= gapBefore[i] ? "after" : "before"));
  return sessions.map((_, i) => {
    const side = sides[i];
    const shared = side === "after" ? sides[i + 1] === "before" : sides[i - 1] === "after";
    const gap = side === "after" ? gapAfter[i] : gapBefore[i];
    return { side, hours: shared ? gap / 2 : gap };
  });
}

/** What ran, how long, and whether it ran hot, read out once for the whole pill or bar. */
const spoken = (s: EveningSession) => `${whatRan(s)}${said(s)}, ${ranFor(s.hours)}`;

/** "Ran hot" in words after the warm mark, the one way every Home chart says it. The mark's spoken words are the pill's. */
const RanHot = () => <span className="pl-tl-ran"><span><span className="warm-mark"><svg viewBox="0 0 10 10" width="8" height="8"><path d="M5 1.5 9 8.5H1z" fill="currentColor" /></svg></span>ran hot</span></span>;

/**
 * A pill as long as the session, in its game's hue, named inside where the whole name fits, with its hours where they
 * fit too. A name that doesn't fit is left out rather than cut short: the key under the chart and the pill's card name it.
 * A session that ran hot ends in the needs-a-look color and says so past its end, where the evening has room.
 * A background task is a quiet line with no name.
 */
function Pill({ s, axis, mark, hue, after }: MarkProps) {
  return (
    <span className={`pl-tl-pill ${s.kind} ${hue}`.trim()} style={{ left: `${(s.start / axis) * 100}%`, width: `${(s.hours / axis) * 100}%`, "--after": (after / s.hours).toFixed(3) } as CSSProperties} {...mark}>
      <span className="sr-only">{spoken(s)}</span>
      {s.kind !== "background" && (
        <span className="pl-tl-in" aria-hidden="true">
          <span className="pl-tl-what">{whatRan(s)}</span>
          <b>{shortFor(s.hours)}</b>
        </span>
      )}
      {s.kind === "hot" && <span className="pl-tl-after" aria-hidden="true"><RanHot /></span>}
    </span>
  );
}

/** A thin bar per session in its game's hue, its hours and name above it as far as the next session starts, each only where it fits whole. */
function Bar({ s, axis, mark, room, hue }: MarkProps) {
  const reach = (room.side === "after" ? s.hours + room.hours : s.hours) / s.hours;
  return (
    <span className={`pl-tl-bar ${s.kind} ${hue}`.trim()} style={{ left: `${(s.start / axis) * 100}%`, width: `${(s.hours / axis) * 100}%`, "--reach": reach.toFixed(3) } as CSSProperties} {...mark}>
      <span className="sr-only">{spoken(s)}</span>
      {s.kind !== "background" && (
        <span className="pl-tl-label" aria-hidden="true">
          <span>
            <b>{shortFor(s.hours)}</b>
            <span className="pl-tl-what">{whatRan(s)}</span>
            {s.kind === "hot" && <RanHot />}
          </span>
        </span>
      )}
    </span>
  );
}

/** The key under the chart: each game in its hue with its hours, so a mark too short for its name is still named. */
function Key({ played, background }: { played: readonly Played[]; background: number }) {
  return (
    <ul className="pl-tl-key" aria-label="Games">
      {played.map((p) => <li key={p.name}><i className={p.hue} aria-hidden="true" /><span>{p.name}</span> <b>{shortFor(p.hours)}</b></li>)}
      {background > 0 && <li className="background"><i aria-hidden="true" /><span>Background tasks</span> <b>{shortFor(background)}</b></li>}
    </ul>
  );
}

/** A phone's line over an evening: each game once with its hours that evening, or the background tasks when nothing was played. */
function dayLine(sessions: readonly EveningSession[]): string {
  const played = sessions.filter((s) => s.kind !== "background");
  const by = new Map<string, { hours: number; hot: boolean }>();
  for (const s of played.length ? played : sessions) {
    const was = by.get(whatRan(s)) ?? { hours: 0, hot: false };
    by.set(whatRan(s), { hours: was.hours + s.hours, hot: was.hot || s.kind === "hot" });
  }
  return [...by].map(([what, { hours: h, hot }]) => `${what} for ${shortFor(h)}${hot ? ", ran hot" : ""}`).join(", ");
}

/** One row per day with a mark for each session after 6 PM: where it started on the evening and how long it ran. */
function Timeline({ days, style, grow }: { days: EveningDay[]; style: EveningsStyle; grow: boolean }) {
  const played = playedOf(days);
  const lead = useLeads();
  // Every session in the week, in order, so the arrow keys step from one evening's last into the next one's first.
  const all = days.flatMap((d) => d.sessions.map((s) => ({ s, day: d.day })));
  const firsts = days.map((_, i) => days.slice(0, i).reduce((n, d) => n + d.sessions.length, 0));
  const m = useMarks({
    n: all.length,
    tip: (i) => sessionTip(all[i].s, all[i].day, hueOf(all[i].s, played)),
    // A game opens its page; anything else opens that evening in Logs, on the part it kept busy.
    onPick: (i) => { const { s, day } = all[i]; if (s.game) lead.game(s.game); else lead.logs(s.kind === "background" ? "cpu" : "gpu", day); },
  });
  const background = days.flatMap((d) => d.sessions).filter((s) => s.kind === "background").reduce((n, s) => n + s.hours, 0);
  const end = Math.max(0, ...days.flatMap((d) => d.sessions.map((s) => s.start + s.hours)));
  const axis = Math.min(MAX_HOURS, Math.max(MIN_HOURS, Math.ceil(end)));
  const Mark = style === "pills" ? Pill : Bar;
  const [ticks, box] = useBox<HTMLSpanElement>();
  // A narrow lane names every second, third or sixth hour, so "6 PM" and the hours after it never run together.
  const step = box ? (TICK_STEPS.find((n) => (box.w / axis) * n >= TICK_PX) ?? TICK_STEPS.at(-1)!) : 1;
  return (
    <div className={`pl-tl${grow ? " grow" : ""}`} data-style={style} style={{ "--max": axis } as CSSProperties}>
      <ul className="pl-tl-rows" aria-label="What ran each evening" {...m.groupProps}>
        {days.map((d, i) => {
          const rooms = roomsOf(d.sessions, axis);
          return (
            <li key={d.day} className="pl-tl-row" style={{ "--i": i } as CSSProperties}>
              <span className="pl-tl-day">{weekday(d.day)}</span>
              <span className="pl-tl-lane">
                {d.sessions.map((s, k) => <Mark key={s.from} s={s} axis={axis} mark={m.mark(firsts[i] + k)} room={rooms[k]} hue={hueOf(s, played)} after={(d.sessions[k + 1]?.start ?? axis) - s.start - s.hours} />)}
                {/* A phone's lane is too narrow to write a name in its pill, so there the evening is a line of its own over them. */}
                {style === "pills" && d.sessions.length > 0 && (
                  <span className="pl-tl-line" aria-hidden="true">{dayLine(d.sessions)}</span>
                )}
                {!d.sessions.length && <span className="pl-tl-none">{i === days.length - 1 ? "Nothing yet today" : "Nothing ran"}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="pl-tl-axis" aria-hidden="true">
        <span />
        <span className="pl-tl-ticks" ref={ticks}>{Array.from({ length: axis + 1 }, (_, h) => <span key={h}>{h % step ? "" : clock(18 + h)}</span>)}</span>
      </div>
      <Key played={played} background={background} />
      {m.node}
    </div>
  );
}

/** The games that took the evenings, longest first, each badge in its game's hue. */
function Games({ days }: { days: EveningDay[] }) {
  return (
    <ul className="pl-games">
      {playedOf(days).slice(0, 3).map((p) => <li key={p.name}><i className={p.hue} aria-hidden="true">{initials(p.name) || p.name[0]}</i><span>{p.name}</span><b>{hours(p.hours)} h</b></li>)}
    </ul>
  );
}

/** The week's evenings. `week` is null while history loads; `recorded` says whether the PC has any history this week. */
export function WeekCard({ week, recorded, name, style = "pills", days: count = 7, background = true, total = true, compact = false }: { week: WeekEvenings | null; recorded: boolean; name: string } & EveningsOptions) {
  const grow = useGrowOnce(`home-week-${style}`);
  const days = (week?.days ?? []).slice(-Math.max(1, count)).map((d) => ({ ...d, sessions: d.sessions.filter((s) => s.kind !== "background" || (background && s.hours >= SLIVER)) }));
  const any = days.some((d) => d.sessions.length);
  const sum = days.flatMap((d) => d.sessions).filter((s) => s.kind !== "background").reduce((n, s) => n + s.hours, 0);
  return (
    <section className={`f-pane bl-week${compact ? " compact" : ""}`} aria-busy={!week || undefined}>
      <CardHead title={count === 7 ? "Evenings this week" : "Evenings"} note={count === 7 ? `After ${sixPm}` : `After ${sixPm}, last ${count} days`} figure={(total || compact) && any ? { value: `${hours(sum)} h`, label: "Played" } : undefined} />
      {!week && <div className="pl-wait" aria-hidden="true" />}
      {week && (any ? (
        compact ? <Games days={days} /> : (
          <Timeline days={days} style={style} grow={grow} />
        )
      ) : (
        <EmptyNote>{recorded
          ? `Nothing ran on ${name} after ${sixPm} ${count === 7 ? "this week" : "these days"}.`
          : `Rig is still learning this week. Evenings you play or leave ${name} working show up here.`}</EmptyNote>
      ))}
    </section>
  );
}
