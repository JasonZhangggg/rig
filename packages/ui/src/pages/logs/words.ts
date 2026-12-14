import { eventKinds, type EventKind, type RecordingInfo } from "@rig/core";
import { dateText } from "../../dateText";

export const clock = (t: number) => dateText(new Date(t), { hour: "numeric", minute: "2-digit" });
export const clockSec = (t: number) => dateText(new Date(t), { hour: "numeric", minute: "2-digit", second: "2-digit" });
export const dayName = (t: number) => {
  const d = new Date(t), today = new Date();
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 864e5);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : dateText(d, { weekday: "long", month: "short", day: "numeric" });
};
/**
 * A moment on a chart, as precise as its span needs: seconds over a few minutes, the clock over a day, the weekday too
 * over a week, and the date over longer, where a weekday alone could be any of four.
 */
export const momentText = (t: number, span: number) => (span < 30 * 60_000 ? clockSec(t) : span <= 864e5 ? clock(t)
  : dateText(new Date(t), span > 8 * 864e5 ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } : { weekday: "short", hour: "numeric", minute: "2-digit" }));
export const shortDay = (t: number) => dateText(new Date(t), { month: "short", day: "numeric" });
export const minutes = (n: number) => (n === 1 ? "1 minute" : n < 60 || n % 60 ? `${n} minutes` : n === 60 ? "1 hour" : `${n / 60} hours`);
export const kindWord = (k: EventKind) => eventKinds.find((x) => x.kind === k)!.one;
export const gb = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);

/** When a recording ran, or what it's waiting for. */
export function whenRan(r: RecordingInfo): string {
  if (r.startedAt == null) return r.state === "pending" ? "Not started yet" : "Never started";
  const end = r.finishedAt ?? r.endsAt ?? r.startedAt;
  return `${dayName(r.startedAt)}, ${clock(r.startedAt)} to ${clock(end)}`;
}

export const stateWord: Record<RecordingInfo["state"], string> = { pending: "Waiting", recording: "Recording", done: "Finished", cancelled: "Stopped early", failed: "Didn't work" };

/** A custom log's state, as Logs' Custom logs list words it. */
export const customWord = (state: NonNullable<RecordingInfo["custom"]>["state"]) => (state === "ended" ? "Ended" : state === "paused" ? "Paused" : state === "error" ? "Not working" : "Logging");

/** A phone-width screen, where charts draw shorter. */
export const isPhone = () => typeof window !== "undefined" && !!window.matchMedia?.("(max-width: 760px)").matches;
