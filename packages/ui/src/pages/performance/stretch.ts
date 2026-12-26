// The readings behind Performance over a stretch of time: the live ones for the last minutes, the background log's days,
// or the history kept every ten minutes, whichever holds it, with what to say while they load, fail or start late.
import { useEffect, useMemo, useState } from "react";
import { asPlayed, HISTORY_WINDOW_MS, historyRecorded, joinRecordings, limitsOf, liveRecorded, machineWord, mainDriveSensor, partByPart, recorded, pausedLabel, weekFrom, type HistoryPoint, type PartsView, type Range as HistoryRange, type Recorded, type RecordedPoint, type Recording, type RecordingInfo } from "@rig/core";
import { reason, useHistory, useHistoryRead, type Read } from "../../reads";
import { useActions, useAppSelector, useData, useStillPC } from "../../state";
import { lastOnly } from "../../heatWords";
import type { Band, ChartMark } from "../logs/Lanes";
import type { Device } from "../logs/PartSummary";
import { clock, dayName } from "../logs/words";
import type { Span, Time } from "./time";

const MIN = 60_000, HOUR = 36e5, DAY = 864e5;

/**
 * A long stretch named by the readings it has: "Last 7 days" only when they go back that far. Readings that start a day or
 * more into it name where they start: "Since 11:23 AM", "Since yesterday", "Since Saturday, Dec 12".
 */
function stretchTitle(title: string, from: number, first: number | undefined): string {
  if (first == null || first - from < DAY) return title;
  const day = dayName(first);
  return day === "Today" ? `Since ${clock(first)}` : day === "Yesterday" ? "Since yesterday" : `Since ${day}`;
}
export const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

const spanMs: Record<Exclude<Span, "day" | "week" | "stretch">, number> = { "1m": MIN, "5m": 5 * MIN, "1h": HOUR, night: 13 * HOUR, month: 30 * DAY };
export const isLive = (s: Span) => s === "1m" || s === "5m" || s === "1h";
const historyRange = (s: Span, from: number, now: number): HistoryRange =>
  s === "month" || now - from > 7 * DAY ? "30d" : s === "week" || s === "night" || now - from > DAY ? "7d" : "24h";

/** Last night: 6 PM to 7 AM, the one that ended this morning, or the one going on now. */
export function lastNight(now: number): { from: number; to: number } {
  const d = new Date(now);
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 7).getTime();
  const to = now >= end ? end : now;
  const from = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 18).getTime();
  return { from, to };
}

/** About this many readings are drawn across a chart, however long it spans. */
const DRAWN = 400;

/**
 * Every reading for a short span; for a long one, each slot's highest reading of each sensor, so a month isn't thousands
 * of points a line and a spike between two drawn points still shows at its height. A slot is drawn at its last reading's
 * time, and slots are fixed in time, so a reading stays drawn as the chart slides.
 */
export function thin(list: readonly RecordedPoint[], from: number, span: number): RecordedPoint[] {
  const inRange = list.filter((p) => p.t >= from - span / 10);
  const step = span / DRAWN;
  if (inRange.length <= DRAWN * 1.5) return inRange;
  const out: RecordedPoint[] = [];
  let slot = NaN;
  for (const p of inRange) {
    const k = Math.floor(p.t / step);
    const last = out[out.length - 1];
    if (last && k === slot) out[out.length - 1] = { t: p.t, v: p.v.map((x, i) => (x == null ? last.v[i] ?? null : last.v[i] == null ? x : Math.max(x, last.v[i]!))) };
    else { out.push(p); slot = k; }
  }
  return out;
}

/** The closer looks the recorder took between two times. */
export const looksIn = (list: RecordingInfo[], from: number, to: number) =>
  list.filter((r) => r.id.startsWith("bg-a-") && r.startedAt != null && Date.parse(r.createdAt) >= from && Date.parse(r.createdAt) < to);

/** The days of the background log that hold a stretch, fetched again whenever one of them grows. Null while they load. */
function useDays(need: RecordingInfo[]): { list: Recording[] | null; failed: Failed | null } {
  const { client } = useActions();
  const pc = useStillPC();
  const [got, setGot] = useState<{ key: string; list: Recording[]; failed?: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // A day keeps at most 360 readings, so after a few hours its count stops growing even as newer ones replace the old.
  // Its newest reading is what moves, so that's in the key too.
  const version = need.map((d) => `${d.id}|${d.finishedAt ?? ""}|${d.sampleCount}|${d.eventCount}`).join(",");
  const ids = need.map((d) => d.id).join(",");
  useEffect(() => {
    let live = true;
    if (!need.length) return;
    Promise.all(need.map((d) => client.recording(pc.id, d.id)))
      .then((list) => live && setGot({ key: ids, list: list.filter((r): r is Recording => !!r) }))
      .catch((e: unknown) => live && setGot({ key: ids, list: [], failed: reason(e) }))
      .finally(() => live && setChecking(false));
    return () => { live = false; };
  }, [client, pc.id, version, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  const mine = got && got.key === ids ? got : null;
  const failed: Failed | null = mine?.failed != null ? { state: "failed", message: mine.failed, checking, again: () => { setChecking(true); setAttempt((n) => n + 1); } } : null;
  return { list: mine ? mine.list : null, failed };
}
type Failed = Extract<Read<unknown>, { state: "failed" }>;

/** What one stretch of the chart shows, and where its readings came from. */
export interface Shown { /** The read behind it failed, so it says so and offers to try again rather than "nothing logged". */ failed?: Failed; r: Recorded | null; /** Every reading, not thinned, for each sensor's exact lowest and highest. */ whole?: Recorded | null; from: number; to: number; title: string; source: string; note?: string; live?: boolean; empty?: string; /** `empty` is a wait, not an answer. */ loading?: boolean }

/** The times a game was on screen, each a stretch of ten-minute windows. */
export function gameBands(points: readonly HistoryPoint[], from: number, to: number): Band[] {
  const out: Band[] = [];
  for (const p of points) {
    if (!p.game || p.t + HISTORY_WINDOW_MS <= from || p.t >= to) continue;
    const last = out[out.length - 1], end = p.t + HISTORY_WINDOW_MS;
    if (last && p.t - last.to <= HISTORY_WINDOW_MS / 2) last.to = end; else out.push({ from: p.t, to: end, kind: "game" });
  }
  return out;
}

export interface Stretch extends Shown {
  span: Span;
  /** The ten-minute history over the stretch, with the games and what was at rest. */
  points: HistoryPoint[];
  /** The history itself, when the stretch is drawn from it and a later read of it failed. */
  older?: Read<unknown>;
  bands: Band[];
  marks?: ChartMark[];
  limits: ReturnType<typeof limitsOf>;
  week: PartsView | null;
  device: Device;
  /** How far back a live chart reaches. */
  liveSpan?: number;
  /** Names the stretch, so a new one draws itself in. */
  key: string;
  /** The day on screen, when it's one the background log kept, and the ones beside it. */
  day?: { before?: () => void; after?: () => void };
  /** The way to a day's own log, or null where there's none. */
  openDay: (midnight: number) => (() => void) | null;
}

export function useStretch({ span, day, cited }: Time, onTime: (t: Partial<Time>) => void): Stretch {
  const pc = useStillPC(), full = useAppSelector((c) => c.pc, Object.is), data = useData("recordings", "live");
  const limits = limitsOf(full), now = Date.now();
  const days = useMemo(() => data.recordings.filter((r) => r.id.startsWith("bg-d-")).sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0)), [data.recordings]);
  const logged = !isLive(span) && span !== "month" && days.length > 0;
  const at = (midnight: number) => days.findIndex((d) => d.startedAt != null && startOfDay(d.startedAt) === midnight);
  // The day picked, or the newest one there's a log of.
  const pick = day === undefined ? 0 : Math.max(0, at(day)), dayInfo = span === "day" && logged ? days[pick] : undefined;
  // Last night and a cited stretch have fixed ends; the rest run up to now.
  const fixed = span === "night" ? lastNight(now) : span === "stretch" && cited ? cited : null;
  const from = dayInfo?.startedAt != null ? startOfDay(dayInfo.startedAt) : fixed ? fixed.from : span === "week" ? weekFrom(now) : span === "day" || span === "stretch" ? now - DAY : now - spanMs[span];
  const to = dayInfo ? from + DAY : fixed ? fixed.to : now;
  const need = !logged ? [] : dayInfo ? [dayInfo] : days.filter((d) => d.startedAt != null && d.startedAt < to && startOfDay(d.startedAt) + DAY > from);
  const dayRead = useDays(need);
  const recs = dayRead.list, checkingDays = dayRead.failed?.checking;
  const read = useHistoryRead(historyRange(span, from, now));
  // Moving to a longer stretch keeps the last one's readings on screen until its own arrive; those don't say where it starts.
  const history = read.points;
  // Each part's usual over the last week, as Home shows it, for the part rows.
  const weekPoints = useHistory("7d");
  const week = useMemo(() => (weekPoints ? partByPart(full, weekPoints) : null), [full, weekPoints]);

  const shown = useMemo((): Shown => {
    const title = span === "1m" ? "Last minute" : span === "5m" ? "Last 5 minutes" : span === "1h" ? "Last hour" : span === "night" ? "Last night" : span === "day" ? (dayInfo ? dayName(from) : "Last 24 hours") : span === "week" ? "Last 7 days"
      : span === "stretch" ? `${dayName(from)}, ${clock(from)} to ${clock(to)}` : "Last 30 days";
    // The moment an answer pointed at, named beside the stretch since its marker is only a line on the chart.
    const marked = cited?.at != null ? `Marked at ${clock(cited.at)}` : "";
    if (isLive(span)) {
      const live = data.live, paused = pausedLabel(full);
      const allLive = live.length > 1 ? liveRecorded(full.readings ?? [], live, pc.kind) : null;
      const r = allLive && { ...allLive, points: thin(allLive.points, from, to - from) };
      const whole = allLive && { ...allLive, points: allLive.points.filter((p) => p.t >= from) };
      const last = live[live.length - 1];
      const every = live.length > 1 ? Math.max(1, Math.round((last.t - live[live.length - 2].t) / 1000)) : null;
      // Rig keeps readings from when it opened, so a long span may start partway.
      const since = live[0] && live[0].t > from + 30_000 ? live[0].t : null;
      // Until then the chart starts where the readings do, so they fill it instead of sitting at its right edge.
      return {
        r: r && r.sensors.length ? r : null, whole, from: since ? Math.min(since, to - 20_000) : from, to, title, live: full.online,
        source: !full.online ? (last ? `Since ${clock(last.t)}` : "") : paused ? paused : every ? `Live, a reading every ${every} s` : "Live, waiting for the next reading",
        note: since ? `Readings start at ${clock(since)}, when Rig opened. For earlier ones, pick Day.` : undefined,
        empty: !full.online ? `${pc.name} is offline, so there's nothing live to show. Pick Day or longer for what it logged.` : "Readings draw here as they come in.",
      };
    }
    if (logged) {
      if (!recs) return { r: null, from, to, title, source: "", empty: "Loading the recording…", loading: true };
      if (dayRead.failed) return { r: null, from, to, title, source: "", failed: dayRead.failed };
      const all = recs.length ? recorded(recs.length === 1 ? recs[0] : joinRecordings(recs), pc.parts?.gpu?.chip, pc.kind, mainDriveSensor(full)) : null;
      const inRange = all ? all.points.filter((p) => p.t >= from && p.t <= to) : [];
      const r = all && { ...all, points: thin(inRange, from, to - from) };
      const first = r?.points[0]?.t ?? from, last = r?.points.at(-1)?.t ?? to;
      // A day draws from its first reading; a stretch up to now draws all of it, so a gap shows as a gap.
      return {
        r: r && r.points.length ? r : null, title: dayInfo ? title : stretchTitle(title, from, r?.points[0]?.t), whole: all ? { ...all, points: inRange } : null,
        from: dayInfo ? first : from, to: dayInfo ? Math.max(last, first + HOUR) : to,
        source: dayInfo ? `${clock(first)} to ${last >= to - MIN ? "midnight" : clock(last)}, every 30 s` : marked,
        empty: "Nothing logged in this stretch.",
      };
    }
    if (read.read.state === "failed") return { r: null, from, to, title, source: "", failed: read.read };
    if (!history) return { r: null, from, to, title, source: "", empty: "Loading readings…", loading: true };
    const points = history.filter((p) => p.t >= from && p.t <= to);
    const whole = points.length ? historyRecorded(points, pc.kind) : null;
    const r = whole && { ...whole, points: thin(whole.points, from, to - from) };
    return {
      r, whole, from, to, title: span === "stretch" || span === "night" || read.range !== historyRange(span, from, now) ? title : stretchTitle(title, from, points[0]?.t), source: marked || "Every 10 minutes while Rig was open",
      note: span !== "month" ? `Turn on the background log in Settings on this ${machineWord(pc.kind)} to keep every sensor every 30 seconds, even while Rig is closed.` : undefined,
      empty: span === "night" ? `Nothing logged on ${pc.name} last night.` : span === "stretch" ? `Nothing logged on ${pc.name} in this stretch.` : `Nothing logged on ${pc.name} in the last ${span === "month" ? "30 days" : span === "week" ? "7 days" : "24 hours"}.`,
    };
  }, [span, data.live, full.readings, full.online, full.pausedSince, recs, history, read.range, read.read, checkingDays, from, to, dayInfo, pc.name, pc.kind, logged]); // eslint-disable-line react-hooks/exhaustive-deps

  const goDay = (k: number) => { const d = days[k]; return d?.startedAt != null ? () => onTime({ span: "day", day: startOfDay(d.startedAt!) }) : undefined; };
  const points = useMemo(() => (history ?? []).filter((p) => p.t + HISTORY_WINDOW_MS > from && p.t <= to).map(asPlayed), [history, dayInfo ? from : Math.floor(from / MIN), dayInfo ? to : Math.floor(to / MIN)]); // eslint-disable-line react-hooks/exhaustive-deps
  // Each closer look is drawn once, as its stretch: a line at the moment it was asked for would sit a few pixels away.
  const bands: Band[] = isLive(span) ? [] : [...gameBands(points, from, to), ...looksIn(data.recordings, from, to).map((l): Band => ({ from: l.startedAt!, to: l.finishedAt ?? l.startedAt!, kind: "look" }))];
  return {
    ...shown, span, points, bands, limits, week, live: isLive(span) && !!shown.live,
    ...(!logged && !isLive(span) && read.read.state === "read" ? { older: read.read } : {}),
    ...(span === "stretch" && cited?.at != null ? { marks: [{ t: cited.at }] } : {}),
    ...(isLive(span) ? { liveSpan: spanMs[span] } : {}),
    key: `${span}|${dayInfo?.id ?? ""}|${span === "stretch" ? from : ""}`,
    device: { laptop: full.kind === "laptop", last: isLive(span) && lastOnly(full), battery: full.battery, asleep: !dayInfo && full.online && full.parts?.gpu?.asleep ? ["gpu"] : [], cpu: full.parts?.cpu && { name: full.parts.cpu.name, kind: full.kind, hot: !!full.issues?.some((i) => i.id === "cpu-hot") } },
    ...(dayInfo ? { day: { before: goDay(pick + 1), after: pick > 0 ? goDay(pick - 1) : undefined } } : {}),
    openDay: (midnight) => (at(midnight) < 0 ? null : () => onTime({ span: "day", day: midnight })),
  };
}
