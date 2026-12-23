import type { ReactNode } from "react";
import { eventSays, eventTitle, stopNote, type PCEvent } from "@rig/core";
import { Row } from "../../components/Rows";
import { useActions, useData, useStillPC } from "../../state";
import { isApp, needsLook, serious, type Highlight } from "./summary";
import { clock, clockSec, dayName, kindWord, shortDay } from "./words";
import { askAbout } from "../../askAbout";
import { openDetail } from "../../components/DetailSheet";
import { eventHelpId } from "../../components/FindingDetail";
import { FINDING } from "../shared";

/** What the counts can pick: one thing that went wrong (its key), the minor entries, or everything (null). */
export type EventPick = string | null;
export const MINOR = "minor";

/** The page at a glance: one big count per thing that went wrong and when it last happened, then the minor entries and all of them. Each is a filter over the list. */
export function Counters({ groups, events, pick, onPick, all = true }: { groups: Highlight[]; events: PCEvent[]; pick: EventPick; onPick: (p: EventPick) => void; /** Show a tile for every event, when nothing else in view clears the pick. */ all?: boolean }) {
  const minor = events.filter((e) => !serious(e));
  const items = [
    ...groups.map((g) => ({ key: g.key as EventPick, n: g.events.length, label: g.short, last: g.last, tone: isApp(g.key) ? "" : " look" })),
    ...(minor.length ? [{ key: MINOR as EventPick, n: minor.length, label: "Minor", last: Math.max(...minor.map((e) => e.t)), tone: " quiet" }] : []),
    ...(all ? [{ key: null as EventPick, n: events.length, label: "All", last: null, tone: " quiet" }] : []),
  ];
  return (
    <div className="lg-tiles" role="group" aria-labelledby="lg-tiles-h">
      {/* Said on screen, so the counts read as filters and not only as figures. */}
      <span id="lg-tiles-h" className="lg-tiles-h">Show only</span>
      {items.map((it) => (
        <button key={it.key ?? "all"} type="button" className={`lg-tile${it.tone}`} aria-pressed={pick === it.key} onClick={() => onPick(pick === it.key ? null : it.key)}>
          <span className="lg-tile-n num">{it.n}</span>
          <span className="lg-tile-label">{it.label}</span>
          {it.last != null && <span className="lg-tile-when">Last {lastWhen(it.last)}</span>}
        </button>
      ))}
    </div>
  );
}

/** The counts' room while the log is read for the first time, so the log under them doesn't move when they come. */
export const CountersWait = () => (
  <div className="lg-tiles is-waiting" aria-hidden="true">
    <span className="lg-tiles-h">Show only</span>
    <span className="lg-tile"><span className="lg-tile-n num">0</span><span className="lg-tile-label">Minor</span><span className="lg-tile-when">Last today</span></span>
  </div>
);

/** "today", "yesterday" or "Nov 10": when a kind of event last happened. */
const lastWhen = (t: number) => { const d = dayName(t); return d === "Today" || d === "Yesterday" ? d.toLowerCase() : shortDay(t); };

/** What Ask is asked about one Windows event. */
export const eventQuestion = (e: PCEvent, pcName: string) =>
  `Windows logged "${eventTitle(e)}" on ${pcName} on ${shortDay(e.t)} at ${clock(e.t)}. What does it mean, and should I do anything?`;

/** The chip an event's question carries. */
export const eventAbout = (e: PCEvent) => askAbout.event(e, `${shortDay(e.t)}, ${clock(e.t)}`);

/** One Windows event: when and what, with what Windows wrote behind Details and a button that asks about it. */
export function EventRow({ e, seconds, fresh, cited, caught, times, crash }: { e: PCEvent; seconds?: boolean; fresh?: boolean; /** A source in Ask pointed at it. */ cited?: boolean; /** A link to the recording that caught it. */ caught?: ReactNode; /** How often the same thing was logged in the list's stretch, as "3 times in 30 days". */ times?: string; /** A blue screen's likely driver: a few words for the row, and what opening it shows. */ crash?: { meta: string; node: ReactNode } }) {
  const { ask } = useActions();
  const pc = useStillPC();
  const data = useData("answering");
  // What to try about it, where Rig has steps for its kind; asking about it is beside that.
  const help = eventHelpId(e, pc.issues ?? []);
  const title = eventTitle(e), says = eventSays(e), note = stopNote(e);
  // The other events about the same thing, so a person who knows Event Viewer finds each of them.
  const also = [...new Set((e.also ?? []).map((a) => `${a.source} ${a.id}`))];
  return (
    <Row fresh={fresh} cited={cited} name={title} title={title} time={seconds ? clockSec(e.t) : clock(e.t)} at={new Date(e.t).toISOString()}
      mark={needsLook(e) ? "look" : "dot"} markLabel={kindWord(e.kind)}
      meta={crash ? <>{times ? `${kindWord(e.kind)}, ${times}` : kindWord(e.kind)} · <span className="cz-meta">{crash.meta}</span></> : `${times ? `${kindWord(e.kind)}, ${times}` : kindWord(e.kind)}${note ? `. ${note}` : ""}`}
      details={<>
        {crash?.node}
        {says && <p className="muted">{says}</p>}
        {/* Who logged it, and the exact second, are for a closer read: the row says what it was. */}
        <p className="faint ev-src">Logged by {e.source} at {clockSec(e.t)} as event {e.id}{also.length > 0 && `, and as ${also.join(" and ")}`}</p>
      </>}
      action={<>{caught}{help && <button type="button" className="btn sm" aria-haspopup="dialog" aria-label={`What to do: ${title}`} onClick={() => openDetail(FINDING, help)}>What to do</button>}<button type="button" className={help ? "btn ghost sm" : "btn sm"} aria-label={`Ask about this event: ${title}`} disabled={data.answering} onClick={() => ask(eventQuestion(e, pc.name), { fresh: true, about: [eventAbout(e)] })}>Ask</button></>} />
  );
}

