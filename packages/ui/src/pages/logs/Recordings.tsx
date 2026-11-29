import type { RecordingInfo } from "@rig/core";
import { Icon } from "../../components/common";
import { useActions, useData, useTempText } from "../../state";
import { minutes, stateWord, whenRan } from "./words";
import { dateText } from "../../dateText";

/** What a recording came to, in a sentence. */
function result(r: RecordingInfo, inUnit: (s: string) => string): string {
  if (r.state === "failed") return r.error ?? "No readings came in. Start a new recording, and if it fails again, restart Rig.";
  if (r.state === "pending") return "Waiting to start.";
  if (r.state === "recording") return "Recording now.";
  return r.headline ? inUnit(r.headline) : r.state === "cancelled" ? "Stopped early." : "Rig has the readings.";
}

/** Recordings as results: what each watched for and what it found. Opening one shows its readings. */
export function Recordings() {
  const { openRecording } = useActions();
  const data = useData("recordings");
  const inUnit = useTempText();
  // The background recorder's logs have their own section below.
  const recordings = data.recordings.filter((r) => !r.background);

  return (
    <section className="lg-section lg-recs" aria-labelledby="lg-recs-h">
      <h2 id="lg-recs-h" className="lg-h">Recordings</h2>
      {recordings.length === 0 ? (
        <p className="muted lg-recs-empty">No recordings yet. When the log can't explain a black screen or a stutter, pick Record at the top to catch it.</p>
      ) : (
        <ul className="rec-list">
          {recordings.map((r) => (
            <li key={r.id}>
              <button type="button" className="rec-row" onClick={() => openRecording(r.id)}>
                <span className="rec-result">{(r.state === "done" || r.state === "cancelled") && <span className="faint">Found: </span>}{result(r, inUnit)}</span>
                <span className="rec-why">{r.reason}</span>
                <span className="rec-meta">{stateWord[r.state]} · {whenRan(r)} · {minutes(r.minutes)}</span>
                <Icon d="M8 4l6 6-6 6" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The custom logs Rig's chat or the person set up: one thing each, read in the background. Each opens its own page. */
export function CustomLogs() {
  const { openRecording } = useActions();
  const data = useData("recordings");
  const custom = data.recordings.filter((r) => r.custom);
  if (!custom.length) return null;
  return (
    <section className="lg-section lg-bg" aria-labelledby="lg-bg-h">
      <h2 id="lg-bg-h" className="lg-h">Custom logs</h2>
      <ul className="rec-list">
        {custom.map((r) => {
          const c = r.custom!;
          return (
            <li key={r.id}>
              <button type="button" className="rec-row" onClick={() => openRecording(r.id)}>
                <span className="rec-result">{c.spec.label}</span>
                <span className="rec-meta">{c.spec.by === "chat" ? "Set up in chat" : "Set up by you"} {dateText(new Date(c.spec.createdAt), { month: "short", day: "numeric" })} · {c.state === "ended" ? "ended" : c.state === "paused" ? "paused" : c.state === "error" ? "not working" : "logging"}</span>
                <Icon d="M8 4l6 6-6 6" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
