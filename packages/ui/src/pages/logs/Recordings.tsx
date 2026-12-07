import type { RecordingInfo } from "@rig/core";
import { ListSection, Row, RowFigure } from "../../components/Rows";
import { useActions, useData, useTempText } from "../../state";
import { useOpenLog } from "../Logs";
import { LogsHead } from "./Head";
import { minutes, shortDay, stateWord } from "./words";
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

/** Recordings as results: what each found, then when and how long. Opening one shows its readings. */
export function Recordings() {
  const data = useData("recordings");
  const inUnit = useTempText();
  // The background recorder's logs are in Readings and Events; custom logs have their own list.
  const recordings = data.recordings.filter((r) => !r.background && !r.custom);
  return (
    <ListSection title="Recordings" className="lg-recs"
      empty={<p className="muted">No recordings yet. When the log can't explain a black screen or a stutter, pick Record to catch it next time.</p>}>
      {recordings.map((r) => {
        const title = result(r, inUnit);
        return (
          <Row key={r.id} name={title} title={title}
            meta={r.state === "done" ? r.reason : `${stateWord[r.state]} · ${r.reason}`}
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
        const state = c.state === "ended" ? "Ended" : c.state === "paused" ? "Paused" : c.state === "error" ? "Not working" : "Logging";
        return (
          <Row key={r.id} name={c.spec.label} title={c.spec.label}
            meta={`${state} · ${c.spec.by === "chat" ? "set up in chat" : "set up by you"} ${dateText(new Date(c.spec.createdAt), { month: "short", day: "numeric" })} · ${c.total.toLocaleString("en-US")} ${c.total === 1 ? "entry" : "entries"}`}
            action={<Open id={r.id} name={c.spec.label} />} />
        );
      })}
    </ListSection>
  );
}
