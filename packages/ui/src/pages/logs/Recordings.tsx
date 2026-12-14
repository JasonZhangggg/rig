import { useRef } from "react";
import { isActive, type RecordingInfo } from "@rig/core";
import { ListSection, Row, RowFigure } from "../../components/Rows";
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

const Open = ({ id, name }: { id: string; name: string }) => {
  const { openRecording } = useActions();
  return <button type="button" className="btn sm" aria-label={`Open: ${name}`} onClick={() => openRecording(id)}>Open</button>;
};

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

/** Recordings as results: what each found, then when and how long. Opening one shows its readings. */
export function Recordings() {
  const data = useData("recordings");
  const inUnit = useTempText();
  // The background recorder's logs are in Readings and Events; custom logs have their own list.
  const recordings = data.recordings.filter((r) => !r.background && !r.custom);
  // A recording started while the list is open slides in at its top; those already there when it opened stay still.
  const known = useRef<Set<string> | null>(null);
  known.current ??= new Set(recordings.map((r) => r.id));
  return (
    <ListSection title="Recordings" className="lg-recs"
      empty={<p className="muted">No recordings yet. When the log can't explain a black screen or a stutter, pick Record to catch it next time.{data.recordings.some((r) => r.background) && " Rig's own background logs are in Readings and Events."}</p>}>
      {recordings.map((r) => {
        const title = result(r, inUnit);
        // A recording under way or waiting says so in its title, so its line under is only what it's for.
        const meta = r.state === "recording" ? <Running r={r} /> : r.state === "done" || r.state === "pending" ? r.reason : `${stateWord[r.state]}. ${r.reason}`;
        return (
          <Row key={r.id} name={title} title={title} meta={meta} fresh={isActive(r) && !known.current!.has(r.id)}
            tag={r.state === "recording" ? <i className="rl-dot" aria-hidden="true" /> : undefined}
            figure={<RowFigure value={r.startedAt != null ? shortDay(r.startedAt) : "Not yet"} word={minutes(r.minutes)} />}
            action={<Open id={r.id} name={r.reason} />} />
        );
      })}
    </ListSection>
  );
}

/** The custom logs Rig's chat or the person set up: one thing each, read in the background. Each opens its own page. */
export function CustomLogs() {
  const data = useData("recordings");
  const custom = data.recordings.filter((r) => r.custom);
  if (!custom.length) return null;
  return (
    <ListSection title="Custom logs" className="lg-bg">
      {custom.map((r) => {
        const c = r.custom!;
        const state = customWord(c.state);
        return (
          <Row key={r.id} name={c.spec.label} title={c.spec.label}
            meta={`${state}, ${c.total.toLocaleString("en-US")} ${c.total === 1 ? "entry" : "entries"}. ${c.spec.by === "chat" ? "Set up in chat" : "Set up by you"} ${dateText(new Date(c.spec.createdAt), { month: "short", day: "numeric" })}`}
            action={<Open id={r.id} name={c.spec.label} />} />
        );
      })}
    </ListSection>
  );
}
