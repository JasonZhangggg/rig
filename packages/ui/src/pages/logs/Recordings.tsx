import { useRef, type ReactNode } from "react";
import { isActive, type RecordingInfo } from "@rig/core";
import { PageRow, PageRows, PageSection } from "../../components/PageList";
import { useKept } from "../../nav";
import { useActions, useData, useTempText } from "../../state";
import { useOpenLog } from "../Logs";
import { LogsHead } from "./Head";
import { useNow } from "./RecordingCard";
import { customWord, minutes, shortDay, stateWord } from "./words";
import { dateText } from "../../dateText";

/** What a recording came to, in a sentence. */
function result(r: RecordingInfo, inUnit: (s: string) => string): string {
  if (r.state === "failed") return r.error ?? "No readings came in. Start a new recording, and if it fails again, restart Rig.";
  if (r.state === "pending") return "Waiting to start.";
  if (r.state === "recording") return "Recording now.";
  return r.headline ? inUnit(r.headline) : r.state === "cancelled" ? "Stopped early." : "Rig has the readings.";
}

/** Logs' Recordings view: the recordings and custom logs, each opening in place. Record, in the views row, is filled here. */
export function RecordingsView() {
  const opened = useOpenLog();
  if (opened) return opened;
  return (
    <div className="page lg-page rl-page">
      <LogsHead />
      <Recordings />
      <CustomLogs />
    </div>
  );
}

/** A recording under way: what it's for and the time left, over a thin bar of how far along it is. */
function Running({ r }: { r: RecordingInfo }) {
  const now = useNow(true);
  if (r.startedAt == null || r.endsAt == null) return <>{r.reason}</>;
  const done = Math.min(1, Math.max(0, (now - r.startedAt) / (r.endsAt - r.startedAt)));
  const left = Math.max(0, Math.ceil((r.endsAt - now) / 60_000));
  return (
    <>
      {r.reason} {left <= 1 ? "Less than a minute left." : `${left} min left.`}
      <span className="bar rl-bar" role="progressbar" aria-label="Recording progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(done * 100)}>
        <i style={{ transform: `translateX(${done * 100 - 100}%)` }} />
      </span>
    </>
  );
}

/** How many rows of a list show before "Show all". */
const FIRST = 3;

/** A list's card, its newest rows and "Show all" for the rest. */
function List({ id, title, children }: { id: string; title: string; children: ReactNode[] }) {
  const [all, setAll] = useKept(`list.${id}`, false);
  return (
    <PageSection id={`${id}-h`} title={title}>
      <PageRows label={title}>{all ? children : children.slice(0, FIRST)}</PageRows>
      {children.length > FIRST && <button type="button" className="f-link list-all" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${children.length}`}</button>}
    </PageSection>
  );
}

/** Recordings as results: what each found, then when and how long. Opening one shows its readings. */
export function Recordings() {
  const data = useData("recordings");
  const { openRecording } = useActions();
  const inUnit = useTempText();
  // The background recorder's logs are in Readings and Events; custom logs have their own list.
  const recordings = data.recordings.filter((r) => !r.background && !r.custom);
  // A recording started while the list is open slides in at its top; those already there when it opened stay still.
  const known = useRef<Set<string> | null>(null);
  known.current ??= new Set(recordings.map((r) => r.id));
  if (!recordings.length) {
    return (
      <PageSection id="recs-h" title="Recordings">
        <p className="muted">No recordings yet. When the log can't explain a black screen or a stutter, pick Record to catch it next time.{data.recordings.some((r) => r.background) && " Rig's own background logs are in Readings and Events."}</p>
      </PageSection>
    );
  }
  return (
    <List id="recs" title="Recordings">
      {recordings.map((r) => {
        // A recording under way or waiting says so in its title, so its line under is only what it's for.
        const meta = r.state === "recording" ? <Running r={r} /> : r.state === "done" || r.state === "pending" ? r.reason : `${stateWord[r.state]}. ${r.reason}`;
        return (
          <PageRow key={r.id} title={result(r, inUnit)} line={meta} wrap goes onOpen={() => openRecording(r.id)} fresh={isActive(r) && !known.current!.has(r.id)}
            tag={r.state === "recording" ? <i className="rl-dot" aria-hidden="true" /> : undefined}
            end={r.startedAt != null ? `${shortDay(r.startedAt)}, ${minutes(r.minutes)}` : minutes(r.minutes)} />
        );
      })}
    </List>
  );
}

/** The custom logs Rig's chat or the person set up: one thing each, read in the background. Each opens its own page. */
export function CustomLogs() {
  const data = useData("recordings");
  const { openRecording } = useActions();
  const custom = data.recordings.filter((r) => r.custom);
  if (!custom.length) return null;
  return (
    <List id="custom" title="Custom logs">
      {custom.map((r) => {
        const c = r.custom!;
        return (
          <PageRow key={r.id} title={c.spec.label} goes onOpen={() => openRecording(r.id)} end={customWord(c.state)}
            line={`${c.total.toLocaleString("en-US")} ${c.total === 1 ? "entry" : "entries"}. ${c.spec.by === "chat" ? "Set up in chat" : "Set up by you"} ${dateText(new Date(c.spec.createdAt), { month: "short", day: "numeric" })}`} />
        );
      })}
    </List>
  );
}
