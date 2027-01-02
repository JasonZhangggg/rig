import type { ReactNode } from "react";
import { eventSays, eventTitle, stopNote, type PCEvent, type RecordingInfo } from "@rig/core";
import { copy } from "../../components/Menu";
import { searchOnline } from "../../components/searchOnline";
import { Row } from "../../components/Rows";
import { useActions, useData, useStillPC } from "../../state";
import { needsLook, serious, type Highlight } from "./summary";
import { clock, clockSec, dayName, shortDay } from "./words";
import { askAbout } from "../../askAbout";
import { DetailSheet, openDetail } from "../../components/DetailSheet";
import { eventHelpId } from "../../components/FindingDetail";
import { FINDING } from "../shared";

/** What the counts can pick: one thing that went wrong (its key), the minor entries, or everything (null). */
export type EventPick = string | null;
/** What Rig itself saw go wrong, which Windows had nothing to log about. */
export const BY_RIG = "rig";
export const MINOR = "minor";

/** What the log holds, by kind: each a filter over the list, with how many there are. */
export function Counters({ groups, events, rig = 0, pick, onPick }: { groups: Highlight[]; events: PCEvent[]; /** Problems Rig saw that Windows didn't log, so the counts add up to the headline's. */ rig?: number; pick: EventPick; onPick: (p: EventPick) => void }) {
  const minor = events.filter((e) => !serious(e)).length;
  const items = [...groups.map((g) => ({ key: g.key, n: g.events.length, label: g.short })), ...(rig ? [{ key: BY_RIG, n: rig, label: "Seen by Rig" }] : []), ...(minor ? [{ key: MINOR, n: minor, label: "Minor" }] : [])];
  // One kind is the whole log: there's nothing to narrow.
  if (items.length < 2) return null;
  return (
    <div className="ev-picks" role="group" aria-label="Show only">
      {items.map((it) => (
        <button key={it.key} type="button" className="ev-pick" aria-pressed={pick === it.key} onClick={() => onPick(pick === it.key ? null : it.key)}>
          {it.label}<span className="num">{it.n}</span>
        </button>
      ))}
    </div>
  );
}

/** What Ask is asked about one Windows event. */
export const eventQuestion = (e: PCEvent, pcName: string) =>
  `Windows logged "${eventTitle(e)}" on ${pcName} on ${shortDay(e.t)} at ${clock(e.t)}. What does it mean, and should I do anything?`;

/** The chip an event's question carries. */
export const eventAbout = (e: PCEvent) => askAbout.event(e, `${shortDay(e.t)}, ${clock(e.t)}`);

/** One Windows event: when and what. Pressing it opens its sheet (EventSheet). `seconds` is a recording's own timeline, with a dot for each. */
export function EventRow({ e, seconds, fresh, cited, times, cause, look, onOpen }: { e: PCEvent; seconds?: boolean; fresh?: boolean; /** A source in Ask pointed at it. */ cited?: boolean; /** How often the same thing was logged in the list's stretch, as "3 times in 30 days". */ times?: string; /** A blue screen's likely driver, in a few words. */ cause?: string; /** The recording that caught it. */ look?: RecordingInfo; onOpen: () => void }) {
  const { ask, openRecording } = useActions();
  const pc = useStillPC(), title = eventTitle(e), note = stopNote(e);
  return (
    <Row menu={() => [
        { label: "What happened", run: onOpen },
        look && { label: "The readings around it", run: () => openRecording(look.id) },
        { label: "Ask about it", run: () => ask(eventQuestion(e, pc.name), { fresh: true, about: [eventAbout(e)] }) },
        { label: "Search online", run: () => searchOnline(`Windows event ${e.id} ${e.source}`) },
        "line", { label: "Copy", run: () => copy([`${title}, ${shortDay(e.t)}, ${clockSec(e.t)}`, eventSays(e), `${e.source}, event ${e.id}`].filter(Boolean).join("\n")) },
      ]} fresh={fresh} cited={cited} name={title} title={title} time={seconds ? clockSec(e.t) : clock(e.t)} at={new Date(e.t).toISOString()} onOpen={onOpen}
      {...(seconds ? { mark: needsLook(e) ? "look" as const : "dot" as const, markLabel: needsLook(e) ? "Needs a look:" : undefined } : {})}
      meta={[times, cause, note].filter(Boolean).join(". ") || undefined} />
  );
}

/** One Windows event's sheet: what Windows wrote, a blue screen's likely driver, what caught it, and the way to what to try and to Ask. */
export function EventSheet({ e, crash, look, onClose }: { e: PCEvent; crash?: ReactNode; /** The recording that caught it. */ look?: RecordingInfo; onClose: () => void }) {
  const { ask, openRecording } = useActions();
  const pc = useStillPC();
  const data = useData("answering");
  // What to try about it, where Rig has steps for its kind.
  const help = eventHelpId(e, pc.issues ?? []);
  const says = eventSays(e), note = stopNote(e);
  // The other events about the same thing, so a person who knows Event Viewer finds each of them.
  const also = [...new Set((e.also ?? []).map((a) => `${a.source} ${a.id}`))];
  return (
    <DetailSheet title={eventTitle(e)} line={`${dayName(e.t)}, ${clock(e.t)}`} onClose={onClose}
      actions={<>
        <button type="button" className="btn ghost" disabled={data.answering} onClick={() => { onClose(); ask(eventQuestion(e, pc.name), { fresh: true, about: [eventAbout(e)] }); }}>Ask about it</button>
        {help && <button type="button" className="btn primary" aria-haspopup="dialog" onClick={() => { onClose(); openDetail(FINDING, help); }}>See what to do</button>}
      </>}>
      <div className="dv-sheet">
        {note && <p>{note}</p>}
        {crash}
        {says && <p>{says}</p>}
        {look && (
          <p><button type="button" className="f-link" onClick={() => openRecording(look.id)}>{look.id.startsWith("bg-a-") ? "See the closer look" : "Open the recording"}</button></p>
        )}
        {/* Who logged it, and the exact second, are for a closer read: the row says what it was. */}
        <p className="faint ev-src">{e.source}, event {e.id}, {clockSec(e.t)}{also.length > 0 && `. Also ${also.join(", ")}`}</p>
      </div>
    </DetailSheet>
  );
}
