import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { dumpForEvent, explainedAs, eventTitle, logTitle, type Alert, type PCEvent, type RecordingInfo } from "@rig/core";
import { Close, Icon } from "../../components/common";
import { DayLabel, FreshCtx, Row, Rows } from "../../components/Rows";
import { useActions, useAppSelector, useData, useStillPC, useTempText, useUI } from "../../state";
import { useEventsRead, useOpenLog } from "../Logs";
import { useKept } from "../../nav";
import { Counters, CountersWait, EventRow, MINOR, type EventPick } from "./Events";
import { LogsHead } from "./Head";
import { Loading } from "../../components/Loading";
import { ReadFailed, readValue } from "../../reads";
import { blueScreen, highlights, serious } from "./summary";
import { causeMeta, CrashCause, CrashSummary, useCrashRead } from "./CrashCause";
import { StopsSummary } from "./Stops";
import { alertRows, issueAction } from "../shared";
import { useOpenIssue } from "../overview/widgets";
import { clock, dayName } from "./words";

const DAY = 864e5;
/** How far back the log reaches: as far as Windows keeps its events here. */
const DAYS = 30;
/** Windows' event log is read again this often while the log is open. */
const EVENTS_EVERY_MS = 30_000;
/** How many days with entries show before "Show older", and how many more each press adds. */
const PAGE_DAYS = 5;
/** How near a closer look's start has to be to an event to be the look Rig took at it. */
const NEAR_MS = 10 * 60_000;

const eventKey = (e: { t: number; source: string; id: number }) => `e${e.t}${e.source}${e.id}`;

/** One line of the log. */
interface Entry { key: string; t: number; problem: boolean; title: string; row: ReactNode; event?: PCEvent; look?: RecordingInfo }

/**
 * The recording that caught each event, so the event's row links to it instead of the recording getting rows of its own:
 * the closer look Rig took at it, or else a recording that was running when it happened.
 */
function caughtBy(events: PCEvent[], recordings: RecordingInfo[]): { by: Map<PCEvent, RecordingInfo>; used: Set<string> } {
  const by = new Map<PCEvent, RecordingInfo>();
  const used = new Set<string>();
  const looks = recordings.filter((r) => r.id.startsWith("bg-a-") && r.startedAt != null);
  for (const r of looks) {
    const at = Date.parse(r.createdAt);
    const title = logTitle(r);
    const near = events.filter((e) => !by.has(e) && Math.abs(e.t - at) <= NEAR_MS);
    const e = near.find((x) => eventTitle(x) === title) ?? near.find(serious);
    if (e) { by.set(e, r); used.add(r.id); }
  }
  for (const r of recordings) {
    if (r.background || r.custom || r.startedAt == null) continue;
    const end = r.finishedAt ?? r.endsAt ?? r.startedAt;
    for (const e of events) if (!by.has(e) && e.t >= r.startedAt && e.t <= end) { by.set(e, r); used.add(r.id); }
  }
  return { by, used };
}

const NONE: PCEvent[] = [];

/** Everything that went wrong on the PC in the last 30 days, newest first, with new entries added as they're written. */
export function EventLog() {
  const opened = useOpenLog();
  const { openRecording, set } = useActions();
  const pc = useStillPC();
  const online = useAppSelector((c) => c.pc.online);
  const data = useData("recordings");
  const alerts = useAppSelector((c) => c.pc.alerts ?? []);
  const read = useEventsRead(EVENTS_EVERY_MS);
  // Each blue screen's likely driver, from the crash dumps Windows kept.
  const crashes = useCrashRead();
  const causes = readValue(crashes);
  // A log that couldn't be read still lists what Rig keeps itself.
  const events = read.state === "failed" ? NONE : readValue(read);
  const [pick, setPick] = useKept<EventPick>("events.pick", null);
  // How far the log was opened with "Show older", kept for Back from a recording or another page.
  const [days, setDays] = useKept("events.days", PAGE_DAYS);
  // What was there when the log first loaded; anything after it is new, and says so for a moment.
  const known = useRef<Set<string> | null>(null);
  // The event a source in Ask pointed at, taken once: its day shows however far the log is open, and its row comes into view.
  const ui = useUI();
  const [cited] = useState(() => (ui.eventAt ? eventKey(ui.eventAt) : null));
  useEffect(() => { if (cited) set({ eventAt: null }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const since = Date.now() - DAYS * DAY;
  const windows = useMemo(() => (events ?? []).filter((e) => e.t >= since), [events]); // eslint-disable-line react-hooks/exhaustive-deps
  const entries = useMemo(() => {
    const open = (r: RecordingInfo) => <button type="button" className="btn sm" onClick={() => openRecording(r.id)}>Open</button>;
    const { by, used } = caughtBy(windows, data.recordings);
    const out: Entry[] = [];
    for (const e of windows) out.push({ key: eventKey(e), t: e.t, problem: serious(e), title: eventTitle(e), row: null, event: e, look: by.get(e) });
    for (const a of alerts) {
      // A crash or a sudden shutdown is in the log already, as Windows wrote it.
      if (a.kind === "stopped") continue;
      const t = Date.parse(a.since);
      if (t < since) continue;
      out.push({ key: `a${a.id}`, t, problem: true, title: a.title, row: <AlertRow a={a} /> });
    }
    for (const r of data.recordings) {
      if (used.has(r.id)) continue;
      if (r.id.startsWith("bg-a-") && r.startedAt != null) {
        // A closer look at something Windows didn't log keeps a row of its own.
        const t = Date.parse(r.createdAt);
        if (t < since) continue;
        out.push({ key: r.id, t, problem: true, title: logTitle(r), row: <Row name={logTitle(r)} title={logTitle(r)} time={clock(t)} at={new Date(t).toISOString()} mark="look"
          meta={`Closer look, ${clock(r.startedAt)} to ${clock(r.finishedAt ?? r.endsAt ?? r.startedAt)}.`} action={open(r)} /> });
      } else if (r.custom) {
        // What a custom log noted; its rows of readings are on its own page, under Recordings.
        for (const n of r.custom.notes) if (n.t >= since) out.push({ key: `${r.id}n${n.t}`, t: n.t, problem: false, title: n.text, row: <Row name={n.text} title={n.text} time={clock(n.t)} at={new Date(n.t).toISOString()} mark="dot" meta={`Custom log: ${r.custom!.spec.label}.`} action={open(r)} /> });
      }
    }
    return out.sort((a, b) => b.t - a.t);
  }, [windows, alerts, data.recordings]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => highlights(windows, pc.name), [windows, pc.name]);
  // How often each thing was logged in the stretch, for the rows of one that keeps happening.
  const repeats = useMemo(() => {
    const n = new Map<string, number>();
    for (const e of windows) if (!explainedAs(e)) n.set(eventTitle(e), (n.get(eventTitle(e)) ?? 0) + 1);
    return n;
  }, [windows]);
  const crashOf = (e: PCEvent) => {
    const d = blueScreen(e) ? dumpForEvent(e, causes) : undefined;
    return d?.cause ? { meta: causeMeta(d.cause), node: <CrashCause cause={d.cause} of={causes!.dumps.length} /> } : undefined;
  };
  const timesOf = (e: PCEvent) => { const n = explainedAs(e) ? 1 : repeats.get(eventTitle(e)) ?? 1; return n > 1 ? `${n} times in ${DAYS} days` : undefined; };

  if (events != null && !known.current) known.current = new Set(entries.map((e) => e.key));
  if (opened) return opened;
  const fresh = (key: string) => !!known.current && !known.current.has(key);

  // A count narrows the log to one thing Windows logged, or the minor entries; pressing it again shows everything.
  const group = groups.find((g) => g.key === pick);
  const inGroup = group ? new Set(group.events) : null;
  const list = group ? entries.filter((e) => e.event && inGroup!.has(e.event)) : pick === MINOR ? entries.filter((e) => e.event && !e.problem) : entries;
  const pickLabel = group ? group.short : pick === MINOR ? "Minor" : null;
  const byDays = byDay(list);
  const citedDay = cited ? byDays.findIndex((g) => g.list.some((en) => en.key === cited)) : -1;
  const shown = byDays.slice(0, Math.max(days, citedDay + 1));
  const older = byDays.slice(shown.length).reduce((n, g) => n + g.list.length, 0);

  return (
    <div className="page lg-page lv-page">
      <LogsHead />
      {events == null && <CountersWait />}
      {windows.length > 0 && <StopsSummary />}
      {windows.length > 0 && <Counters groups={groups} events={windows} pick={pick} all={false} onPick={(p) => { setPick(p); setDays(PAGE_DAYS); }} />}
      {causes && windows.some(blueScreen) && <CrashSummary view={causes} />}
      {/* More than one blue screen most likely has something to say, so its line keeps its place while the dumps are read. */}
      {crashes.state === "reading" && windows.filter(blueScreen).length > 1 && <Loading className="cz is-reading">Reading the crash dumps Windows kept…</Loading>}
      <section className="lv-feed" aria-labelledby="lv-feed-h">
        <div className="lg-ev-head">
          <h2 id="lv-feed-h" className="lg-h">Log</h2>
          {pickLabel && <button type="button" className="chip no-dot lg-chip" aria-label={`Remove filter: ${pickLabel}`} onClick={() => { setPick(null); setDays(PAGE_DAYS); }}>{pickLabel}<span aria-hidden="true"><Close size={14} /></span></button>}
          {/* What keeps the list current, beside the list it's about. */}
          {online ? read.state === "read" && !read.failed && <span className="lv-badge on">Live</span> : <span className="lv-badge">Offline, showing what Rig last read</span>}
        </div>
        {/* Everything arrives at once, so rows never push each other down as the log is read. */}
        {events == null ? <Loading rows={5} shape="event">Reading the logs…</Loading>
          : <>
            {/* Windows' log couldn't be read: says so, so it isn't taken for a quiet month. What Rig keeps itself still lists. */}
            <ReadFailed read={read} what="the event log" chart={read.state === "failed"} />
            {/* A new filter fades its list in, so the swap reads as one list changing, not the page jumping. */}
            <div key={pick ?? ""} className="lv-list">
              {list.length === 0 ? read.state !== "failed" && (
                // A quiet month is good news, so it reads as one: a tick, then the words.
                <p className="lv-none"><span className="lv-none-mark"><Icon d="M5 10.5 8.5 14 15 6.5" /></span>{`Nothing logged on ${pc.name} in the last 30 days.`}</p>
              )
                : shown.map((g) => (
                  <section key={g.day} className="ev-group" aria-label={g.day}>
                    <DayLabel day={g.day} count={g.list.length} one="entry" many="entries" />
                    <Rows timeline>
                      {g.list.map((en) => en.event
                        ? <EventRow key={en.key} e={en.event} times={timesOf(en.event)} crash={crashOf(en.event)} fresh={fresh(en.key)} cited={en.key === cited} caught={en.look && <CaughtLink look={en.look} title={eventTitle(en.event)} onOpen={openRecording} />} />
                        : <FreshRow key={en.key} fresh={fresh(en.key)}>{en.row}</FreshRow>)}
                    </Rows>
                  </section>
                ))}
            </div>
          </>}
        {older > 0 && <button type="button" className="f-link lv-more" onClick={() => setDays(days + PAGE_DAYS)}>Show older ({older})</button>}
      </section>
    </div>
  );
}

/** Entries split by day, so last night's don't read as this afternoon's. */
function byDay(list: Entry[]) {
  const out: { day: string; list: Entry[] }[] = [];
  for (const en of list) { const name = dayName(en.t); if (out[out.length - 1]?.day === name) out[out.length - 1].list.push(en); else out.push({ day: name, list: [en] }); }
  return out;
}

/** The link from an event to what caught it, named for what it opens: a closer look Rig took, or a recording. */
function CaughtLink({ look, title, onOpen }: { look: RecordingInfo; title: string; onOpen: (id: string) => void }) {
  const word = look.id.startsWith("bg-a-") ? "Closer look" : "Recording";
  return <button type="button" className="btn ghost sm" aria-label={`${word}: ${title}`} onClick={() => onOpen(look.id)}>{word}</button>;
}

/** Marks a row that came in while the page was open, so the eye finds it. */
function FreshRow({ fresh, children }: { fresh: boolean; children: ReactNode }) {
  return <FreshCtx.Provider value={fresh}>{children}</FreshCtx.Provider>;
}

/** A problem Rig is watching that's still going on, like a part running hot. */
function AlertRow({ a }: { a: Alert }) {
  const t = Date.parse(a.since);
  const inUnit = useTempText();
  const openIssue = useOpenIssue();
  const issues = useAppSelector((c) => c.pc.issues);
  const [row] = alertRows([a], issues);
  return (
    <Row name={inUnit(a.title)} title={inUnit(a.title)} time={clock(t)} at={a.since} mark="look" markLabel="Still going"
      meta={`Still going. ${inUnit(a.detail)}`}
      action={<button type="button" className="btn sm" aria-label={`${issueAction(row)}: ${a.title}`} onClick={() => openIssue(row)}>{issueAction(row)}</button>} />
  );
}
