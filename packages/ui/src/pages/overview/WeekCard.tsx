import type { CSSProperties } from "react";
import type { EveningDay, EveningSession, SessionKind, WeekEvenings } from "@rig/core";
import { useTip, type TipContent } from "../../components/Tip";
import { dateText } from "../../dateText";
import { CardHead, EmptyNote, hours, longWeekday, useBox, useGrowOnce, weekday } from "./parts";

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

/** A session's card: what ran, the evening, when it started and how long it ran. */
const sessionTip = (s: EveningSession, day: number): TipContent => ({
  title: whatRan(s),
  rows: [
    { name: longWeekday(day), value: dateText(s.from, { hour: "numeric", minute: "2-digit" }) },
    { name: "Ran for", value: ranFor(s.hours) },
  ],
  note: s.kind === "hot" ? "Ran hot" : undefined,
});

/** How much free evening lies on each side of a session, in hours, that its name may use. */
type Room = { side: "before" | "after"; hours: number };
type MarkProps = { s: EveningSession; axis: number; on: ReturnType<typeof useTip>["on"]; day: number; room: Room };

/**
 * The free stretch each session's name may take when it doesn't fit inside its own pill: the gap on its roomier side,
 * up to the next session or the edge of the evening, halved where the neighbour wants the same gap.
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

/**
 * A pill as long as the session. Its name and hours sit inside when the pill has room for them; a shorter pill keeps
 * its hours and puts the name in the free lane beside it, never past the next session; the shortest show only the pill.
 */
function Pill({ s, axis, on, day, room }: MarkProps) {
  const what = whatRan(s);
  return (
    <span className={`pl-tl-pill ${s.kind}`} data-side={room.side} data-unit={s.hours < 0.1 ? "min" : "h"} style={{ left: `${(s.start / axis) * 100}%`, width: `${(s.hours / axis) * 100}%`, "--room": (room.hours / s.hours).toFixed(3) } as CSSProperties} {...on(sessionTip(s, day))}>
      <span className="sr-only">{spoken(s)}</span>
      <span className="pl-tl-in" aria-hidden="true">
        {s.kind === "hot" && <i className="pl-tl-dot" />}
        <span className="pl-tl-what">{what}</span>
        <b>{shortFor(s.hours)}{s.kind === "hot" && <span className="pl-tl-hot"> ran hot</span>}</b>
      </span>
      <span className="pl-tl-out" aria-hidden="true"><span>{what}</span></span>
    </span>
  );
}

/** A thin bar per session with its game named above it, as far as the next session starts. */
function Bar({ s, axis, on, day, room }: MarkProps) {
  const what = whatRan(s);
  const reach = (room.side === "after" ? s.hours + room.hours : s.hours) / s.hours;
  return (
    <span className={`pl-tl-bar ${s.kind}`} style={{ left: `${(s.start / axis) * 100}%`, width: `${(s.hours / axis) * 100}%`, "--reach": reach.toFixed(3) } as CSSProperties} {...on(sessionTip(s, day))}>
      <span className="sr-only">{spoken(s)}</span>
      <span className="pl-tl-label" aria-hidden="true"><span><b>{shortFor(s.hours)}</b> {what}{s.kind === "hot" && <span className="warm-mark"><svg viewBox="0 0 10 10" width="8" height="8"><path d="M5 1.5 9 8.5H1z" fill="currentColor" /></svg></span>}</span></span>
    </span>
  );
}

/** One row per day with a mark for each session after 6 PM: where it started on the evening and how long it ran. */
function Timeline({ days, style, grow }: { days: EveningDay[]; style: EveningsStyle; grow: boolean }) {
  const t = useTip();
  const end = Math.max(0, ...days.flatMap((d) => d.sessions.map((s) => s.start + s.hours)));
  const axis = Math.min(MAX_HOURS, Math.max(MIN_HOURS, Math.ceil(end)));
  const Mark = style === "pills" ? Pill : Bar;
  const [ticks, box] = useBox<HTMLSpanElement>();
  // A narrow lane names every second, third or sixth hour, so "6 PM" and the hours after it never run together.
  const step = box ? (TICK_STEPS.find((n) => (box.w / axis) * n >= TICK_PX) ?? TICK_STEPS.at(-1)!) : 1;
  return (
    <div className={`pl-tl${grow ? " grow" : ""}`} data-style={style} style={{ "--max": axis } as CSSProperties}>
      <ul className="pl-tl-rows">
        {days.map((d, i) => {
          const rooms = roomsOf(d.sessions, axis);
          return (
            <li key={d.day} className="pl-tl-row" style={{ "--i": i } as CSSProperties}>
              <span className="pl-tl-day">{weekday(d.day)}</span>
              <span className="pl-tl-lane">
                {Array.from({ length: axis }, (_, h) => <i key={`h${h}`} className="pl-tl-hour" style={{ left: `${(h / axis) * 100}%` }} aria-hidden="true" />)}
                {d.sessions.map((s, k) => <Mark key={s.from} s={s} axis={axis} on={t.on} day={d.day} room={rooms[k]} />)}
                {/* A phone's lane is too narrow to write a name in its pill, so there the evening is a line of its own over them. */}
                {style === "pills" && d.sessions.length > 0 && (
                  <span className="pl-tl-line" aria-hidden="true">{d.sessions.map((s) => `${whatRan(s)} · ${shortFor(s.hours)}${s.kind === "hot" ? ", ran hot" : ""}`).join(", ")}</span>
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
      {t.node}
    </div>
  );
}

/** The games that took the evenings, longest first. */
function Games({ days }: { days: EveningDay[] }) {
  const by = new Map<string, number>();
  for (const s of days.flatMap((d) => d.sessions)) if (s.kind !== "background") by.set(whatRan(s), (by.get(whatRan(s)) ?? 0) + s.hours);
  const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 3);
  return (
    <ul className="pl-games">
      {top.map(([game, h]) => <li key={game}><i aria-hidden="true">{initials(game) || game[0]}</i><span>{game}</span><b>{hours(h)} h</b></li>)}
    </ul>
  );
}

/** The week's evenings. `week` is null while history loads; `recorded` says whether the PC has any history this week. */
export function WeekCard({ week, recorded, name, style = "pills", days: count = 7, background = true, total = true, compact = false }: { week: WeekEvenings | null; recorded: boolean; name: string } & EveningsOptions) {
  const grow = useGrowOnce(`home-week-${style}`);
  const days = (week?.days ?? []).slice(-Math.max(1, count)).map((d) => (background ? d : { ...d, sessions: d.sessions.filter((s) => s.kind !== "background") }));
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
