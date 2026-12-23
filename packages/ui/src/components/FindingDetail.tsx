// What to do about something Rig found, in the side sheet: what it means, the steps in order with a button to what Rig
// already has for each, and what Rig saw. No AI needed; asking Rig is the second way on. Opened from anywhere a finding,
// an alert or an event is pressed (Home, Logs, Safety, search) with openDetail(FINDING, id):
//   a finding's or alert's id    what to do about it
//   "all"                        everything on Home's Things to look at
//   "event:<t>:<source>:<id>"    one Windows event
//   "code:<code>"                an error code someone pasted (core/src/errorCodes.ts)
// Steps come from core/src/helpSteps.ts and, for sudden shutdowns, stops.ts.

import { createContext, useContext, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  codeHelp, eventSays, eventTitle, everyStop, EXPLAINED_WORDS, explainedAs, GRAPHICS_DLL, isBlueScreen, moduleOf, limitsOf, recipeOf, stepsFor, stopDuring, stopsView, writtenAt,
  type AskContext, type HelpLink, type Issue, type IssueStep, type PCEvent, type RecipeStep, type StopReason, type StopsView,
} from "@rig/core";
import { askAbout } from "../askAbout";
import { readValue, useHistory } from "../reads";
import { useActions, useAppSelector, useData, useMachineWord, useStillPC, useTempText } from "../state";
import { useEventsRead } from "../pages/Logs";
import { eventAbout, eventQuestion } from "../pages/logs/Events";
import { useHere, useRecorder } from "../pages/logs/Recorder";
import { clock, shortDay } from "../pages/logs/words";
import { followLink, FINDING, issueAction, opensSheet } from "../pages/shared";
import { useHomeIssues, useMarkDone, useOpenIssue } from "../pages/overview/widgets";
import { DetailSheet, useDetail } from "./DetailSheet";
import { RecipeCard } from "./change";
import { Fold } from "./Fold";
import { Icon } from "./common";
import { Loading } from "./Loading";
import { OpenButton, OpenCard } from "./InPlace";

/** How many steps show before the rest are a press away: the ones worth trying first. */
const FIRST_STEPS = 4;

const onHash = (cb: () => void) => { window.addEventListener("hashchange", cb); return () => window.removeEventListener("hashchange", cb); };

/** Shuts the sheet, for a step's button that goes somewhere on the page under it. */
const Shut = createContext(() => {});

/** The one place the sheet is drawn, over whichever page is open. Each step of history keeps its own, so Back finds it as it was. */
export function FindingSheet() {
  const at = useSyncExternalStore(onHash, () => location.hash);
  return <Sheet key={at} />;
}

function Sheet() {
  const [open, setOpen] = useDetail(FINDING);
  // Opened from the list of all of them: a way back to it.
  const [fromAll, setFromAll] = useState(false);
  if (!open) return null;
  const close = () => { setFromAll(false); setOpen(null); };
  const show = (id: string) => { setFromAll(true); setOpen(id); };
  const back = fromAll && open !== "all" ? <button type="button" className="f-link fd-back" onClick={() => { setFromAll(false); setOpen("all"); }}><Icon d="M12 4 6 10l6 6" />All things to look at</button> : null;
  if (open === "all") return <All onOpen={show} onClose={close} />;
  return (
    <Shut.Provider value={close}>
      {open.startsWith("code:") ? <Code id={open.slice(5)} onClose={close} />
        : open.startsWith("event:") ? <EventHelp id={open} onClose={close} />
          : <Finding key={open} id={open} back={back} onClose={close} />}
    </Shut.Provider>
  );
}

// ----- One finding -----

/** The last one there was, so what's being read doesn't go when it clears. */
function useLast<T>(v: T | undefined): T | undefined {
  const last = useRef(v);
  if (v !== undefined) last.current = v;
  return last.current;
}

function Finding({ id, back, onClose }: { id: string; back: ReactNode; onClose: () => void }) {
  const { issues } = useHomeIssues();
  const all = useAppSelector((c) => c.pc.issues) ?? [];
  const pc = useStillPC();
  const parts = useAppSelector((c) => c.pc.parts);
  const markDone = useMarkDone();
  const inUnit = useTempText();
  // One marked done, or one that clears while it's being read, stays as it was until the sheet is closed.
  const found = useLast(issues.find((i) => i.id === id) ?? all.find((i) => i.id === id));
  const stops = /^shutdowns|^alert-stopped:off/.test(id);
  if (!found) return stops ? <Stops back={back} onClose={onClose} /> : null;
  if (stops) return <Stops issue={found} back={back} onClose={onClose} />;
  const steps = stepsFor(found, { kind: pc.kind, board: pc.board, parts });
  return (
    <DetailSheet title={inUnit(found.title)} line={<Line issue={found} />} onClose={onClose}
      actions={<Actions ask={found.ask ?? `${found.title}. ${found.body} What should I do?`} about={[askAbout.finding(found)]} onClose={onClose} onDone={found.severity === "ok" ? undefined : () => { markDone(found); onClose(); }} />}>
      {back}
      <div className="fd">
        <p className="fd-says">{inUnit(found.body)}</p>
        <Steps steps={steps} why={found.title} />
        <Saw lines={(found.evidence ?? []).map(inUnit)} />
      </div>
    </DetailSheet>
  );
}

const Line = ({ issue }: { issue: Pick<Issue, "severity" | "at"> }) => {
  const look = issue.severity === "warn" || issue.severity === "bad";
  return <span className={look ? "fd-line is-look" : "fd-line"}>{look ? "Needs a look" : "Worth knowing"}{issue.at ? `, last on ${shortDay(issue.at)}` : ""}</span>;
};

/** The sheet's foot: asking Rig, for someone who wants to talk it through, and marking it done. */
function Actions({ ask: q, about, onClose, onDone }: { ask: string; about?: AskContext[]; onClose: () => void; onDone?: () => void }) {
  const { ask } = useActions();
  const inUnit = useTempText();
  const { answering } = useData("answering");
  return (
    <>
      {onDone && <button type="button" className="btn ghost" onClick={onDone}>Mark done</button>}
      <button type="button" className="btn" disabled={answering} onClick={() => { onClose(); ask(inUnit(q), { fresh: true, about }); }}>Ask Rig about it</button>
    </>
  );
}

/** What Rig read that led here. */
const Saw = ({ lines }: { lines: string[] }) => (lines.length ? (
  <section className="fd-saw" aria-labelledby="fd-saw-h"><h3 id="fd-saw-h">What Rig saw</h3><ul>{lines.map((l) => <li key={l}>{l}</li>)}</ul></section>
) : null);

/** The steps in the order to try them. The first has the sheet's one filled button. */
function Steps({ steps, why, title = "What to do" }: { steps: IssueStep[]; why: string; title?: string }) {
  const [more, setMore] = useState(false);
  // One more than shows is shown: "1 more" takes the same room.
  const shown = more || steps.length <= FIRST_STEPS + 1 ? steps : steps.slice(0, FIRST_STEPS);
  if (!steps.length) return null;
  const main = steps.find((s) => s.open)?.id;
  return (
    <section className="fd-steps" aria-labelledby="fd-steps-h">
      <h3 id="fd-steps-h">{title}{steps.length > 1 && <span>, in this order</span>}</h3>
      <ol>{shown.map((s) => <Step key={s.id} s={s} why={why} main={s.id === main} />)}</ol>
      {shown.length < steps.length && <button type="button" className="f-link" onClick={() => setMore(true)}>{steps.length - shown.length} more to try</button>}
    </section>
  );
}

function Step({ s, why, main }: { s: IssueStep; why: string; main: boolean }) {
  const actions = useActions(), shut = useContext(Shut);
  const inUnit = useTempText();
  const has = useAppSelector((c) => !s.open?.part || !!c.pc.parts?.[s.open.part], Object.is);
  const canChange = useHere() && !!actions.client.previewStep && !!actions.client.applyStep;
  const [open, setOpen] = useState(false);
  const to = s.open, recipe = to?.recipe, cls = main ? "btn primary sm" : "btn sm";
  // Another page takes the sheet with it, and Back finds it open again. A dialog, or the page that's under it, needs it out of the way.
  const follow = () => {
    const at = location.hash;
    if (to!.dialog) shut();
    followLink(to!, actions);
    if (!to!.dialog) setTimeout(() => { if (location.hash === at) shut(); }, 50);
  };
  // A step whose part this PC doesn't have, or a change that can't be made from here, says what to do with no button.
  const button = !to || !has || (recipe && !canChange) ? null
    : recipe ? <OpenButton id={`fd-${s.id}`} className={cls} open={open} onToggle={() => setOpen(!open)}>{to.label}…</OpenButton>
      : <button type="button" className={cls} onClick={follow}>{to.label}</button>;
  return (
    <li>
      <b>{s.title}</b>
      <p>{inUnit(s.detail)}</p>
      {button}
      {recipe && open && <OpenCard id={`fd-${s.id}`} className="fd-card"><RecipeCard step={{ kind: "recipe", id: recipe.id, params: { state: recipe.state } } satisfies RecipeStep} title={recipeTitle(recipe)} why={why} onClose={() => setOpen(false)} /></OpenCard>}
    </li>
  );
}
const recipeTitle = (r: NonNullable<HelpLink["recipe"]>) => `Turned ${recipeOf(r.id)?.title.toLowerCase() ?? r.id} ${r.state}`;

// ----- Sudden shutdowns -----

const NO_EVENTS: PCEvent[] = [];

/** The PC's sudden shutdowns, from the same list Logs shows, and what stops.ts makes of them. */
export function useStops(): { view: StopsView | null; every: PCEvent[]; again: () => void; reading: boolean } {
  const read = useEventsRead();
  const events = read.state === "failed" ? NO_EVENTS : readValue(read);
  const history = useHistory("30d");
  const pc = useAppSelector((c) => ({ kind: c.pc.kind, limits: limitsOf(c.pc), power: c.pc.parts?.gpu?.powerLimit }), (a, b) => JSON.stringify(a) === JSON.stringify(b));
  const now = Date.now();
  return { view: events ? stopsView(events, { ...pc, history: history ?? [] }, now) : null, every: events ? everyStop(events, now, 30) : [], again: read.again, reading: events == null };
}

/** Five shutdowns with no crash code, as one page: what Rig knows, what to check, which of them the person can explain, and how it stands since. */
function Stops({ issue, back, onClose }: { issue?: Issue; back: ReactNode; onClose: () => void }) {
  const { view, every, again, reading } = useStops();
  const markDone = useMarkDone();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const { client } = useActions();
  const inUnit = useTempText();
  const [saying, setSaying] = useState(false);
  const can = !!client.explainStop && useHere();
  const n = view?.stops.length ?? 0;
  const title = issue && issue.id !== "shutdowns" && !issue.id.startsWith("alert-") ? inUnit(issue.title) : view?.title ?? (reading ? issue?.title ?? "Sudden shutdowns" : "Every sudden shutdown has a reason");
  const about = issue ? [askAbout.finding(issue)] : undefined;
  return (
    <DetailSheet title={title} onClose={onClose}
      line={reading ? "Reading Windows' log…" : view ? <span className={view.since.fixed ? "fd-line" : "fd-line is-look"}>{view.since.line}</span> : every.length ? "Nothing left for Rig to look for." : undefined}
      actions={(view || reading) && <Actions ask={`${title} in the last 30 days. Look at what came before each one and tell me the most likely cause.`} about={about} onClose={onClose} onDone={issue && !issue.id.startsWith("alert-") ? () => { markDone(issue); onClose(); } : undefined} />}>
      {back}
      <div className="fd">
        {reading && <Loading rows={5}>Reading Windows' log…</Loading>}
        {view?.says.map((s) => <p key={s} className="fd-says">{inUnit(s)}</p>)}
        {every.length > 0 && can && (
          <section className="fd-why">
            <button type="button" className="f-link" aria-expanded={saying || !view} aria-controls="fd-why" onClick={() => setSaying(!saying)} disabled={!view}>{n === 1 ? "Do you know what it was?" : "Do you know what any of them were?"}</button>
            <Fold id="fd-why" open={saying || !view}>
              <p className="muted">Rig leaves the ones you explain out of the count.</p>
              <ul>
                {every.map((e) => <Explain key={writtenAt(e)} e={e} onSay={(why) => client.explainStop!(pcId, writtenAt(e), why).then(again)} />)}
              </ul>
            </Fold>
          </section>
        )}
        {view && <Steps steps={view.steps} why={view.title} title="What to check" />}
        {view && <Watching />}
      </div>
    </DetailSheet>
  );
}

function Explain({ e, onSay }: { e: PCEvent; onSay: (why: StopReason | null) => Promise<void> }) {
  const { toast } = useActions();
  const when = `${shortDay(e.t)}, ${clock(e.t)}`, asleep = stopDuring(e) === "sleep";
  return (
    <li>
      <span><b className="num">{when}</b>{asleep && <small>Going to sleep or asleep</small>}</span>
      <select className="fd-pick" aria-label={`What happened on ${when}`} value={explainedAs(e) ?? ""} onChange={(x) => { void onSay((x.target.value || null) as StopReason | null).catch(() => toast("Couldn't save that. Try again.")); }}>
        <option value="">I don't know</option>
        {(["button", "power"] as const).map((k) => <option key={k} value={k}>{EXPLAINED_WORDS[k].replace(/^You held/, "I held").replace(/\.$/, "")}</option>)}
      </select>
    </li>
  );
}

/** What Rig does about the next one: its background log is what can say how warm it was just before. */
function Watching() {
  const rec = useRecorder();
  const { toast } = useActions();
  const word = useMachineWord();
  const off = rec && rec.status.service !== "running";
  return (
    <section className="fd-saw" aria-labelledby="fd-next-h">
      <h3 id="fd-next-h">If it happens again</h3>
      <p className="fd-says">{off ? `Rig's background log is off, so it couldn't say what the ${word} was doing just before.` : "Rig is keeping readings all the time, so it can say how warm and busy it was just before."}</p>
      {off && <button type="button" className="btn sm" disabled={rec.busy} onClick={() => void rec.turnOn().catch(() => toast("Couldn't turn on the background log. Try again, and choose Yes if Windows asks for permission."))}>{rec.busy ? "Waiting…" : "Turn on the background log"}</button>}
    </section>
  );
}

// ----- An event, a code, and everything at once -----

/** The steps for a Windows event of its kind, whether or not it adds up to a finding. */
export const eventHelpId = (e: PCEvent, issues: readonly Issue[]): string | null => {
  const of = (re: RegExp) => issues.find((i) => re.test(i.id) && i.severity !== "ok")?.id;
  if (e.kind === "shutdown") return explainedAs(e) ? null : of(/^shutdowns/) ?? "shutdowns";
  if (isBlueScreen(e)) return of(/^crashes$/) ?? key(e);
  if (e.kind === "driver") return of(/^driver-resets$/) ?? key(e);
  if (e.kind === "hardware") return of(/^whea-/) ?? key(e);
  if (e.kind === "disk") return of(/^disk-errors$/) ?? key(e);
  if (e.kind === "crash") return inGraphics(e) ? of(/^app-crash-graphics$/) ?? key(e) : key(e);
  return null;
};
const key = (e: PCEvent) => `event:${e.t}:${e.source}:${e.id}`;
const inGraphics = (e: PCEvent) => GRAPHICS_DLL.test(moduleOf(e.message) ?? "");
const KIND_ID = (e: PCEvent) => (isBlueScreen(e) ? "crashes" : e.kind === "crash" ? (inGraphics(e) ? "app-crash-graphics" : "app-crash") : e.kind === "driver" ? "driver-resets" : e.kind === "disk" ? "disk-errors" : e.level === "warning" ? "whea-corrected" : "whea-fatal");

function EventHelp({ id, onClose }: { id: string; onClose: () => void }) {
  const events = readValue(useEventsRead());
  const e = events?.find((x) => key(x) === id);
  const pc = useStillPC();
  const parts = useAppSelector((c) => c.pc.parts);
  if (!e) return null;
  const once = (e.kind === "crash" && !isBlueScreen(e)) || e.kind === "disk" || e.kind === "driver" || (e.kind === "hardware" && e.level === "warning");
  return (
    <DetailSheet title={eventTitle(e)} line={`${shortDay(e.t)}, ${clock(e.t)}`} onClose={onClose} actions={<Actions ask={eventQuestion(e, pc.name)} about={[eventAbout(e)]} onClose={onClose} />}>
      <div className="fd">
        {eventSays(e) && <p className="fd-says">{eventSays(e)}</p>}
        <p className="fd-says">{once ? "Once in a while is nothing to act on. If it keeps coming, this is what to try." : "If it happens again, this is what to try."}</p>
        <Steps steps={stepsFor({ id: KIND_ID(e) }, { kind: pc.kind, board: pc.board, parts })} why={eventTitle(e)} />
      </div>
    </DetailSheet>
  );
}

function Code({ id, onClose }: { id: string; onClose: () => void }) {
  const pc = useStillPC();
  const parts = useAppSelector((c) => c.pc.parts);
  const h = codeHelp(id, { kind: pc.kind, board: pc.board, parts });
  if (!h) return null;
  return (
    <DetailSheet title={h.title} onClose={onClose} actions={<Actions ask={h.ask} onClose={onClose} />}>
      <div className="fd">
        {h.body && <p className="fd-says">{h.body}</p>}
        <Steps steps={h.steps} why={h.title} />
      </div>
    </DetailSheet>
  );
}

/** Everything on Things to look at, for a Home tile too small to list it: what needs a look first, then what's worth knowing. */
function All({ onOpen, onClose }: { onOpen: (id: string) => void; onClose: () => void }) {
  const { issues } = useHomeIssues();
  const openIssue = useOpenIssue();
  const inUnit = useTempText();
  const list = issues.filter((i) => i.severity !== "ok"), look = list.filter((i) => i.severity !== "info"), know = list.filter((i) => i.severity === "info");
  const rows = (of: Issue[]) => (
    <ul className="fd-all">
      {of.map((i) => (
        <li key={i.id}>
          <button type="button" onClick={() => { if (opensSheet(i)) onOpen(i.id); else { onClose(); openIssue(i); } }}><b>{inUnit(i.title)}</b><small>{issueAction(i)}</small></button>
        </li>
      ))}
    </ul>
  );
  return (
    <DetailSheet title="Things to look at" line={list.length ? undefined : "Nothing left on the list."} onClose={onClose}>
      <div className="fd">
        {look.length > 0 && <section><h3>Needs a look</h3>{rows(look)}</section>}
        {know.length > 0 && <section><h3>Worth knowing</h3>{rows(know)}</section>}
      </div>
    </DetailSheet>
  );
}
