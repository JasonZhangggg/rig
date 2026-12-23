// "What's wrong?": the guided check, in the side sheet. Pick a problem, answer at most two questions, watch Rig's own
// reads rule causes in or out, then try one thing at a time, each followed by "Did that help?". No AI until every one of
// them has been tried, and then Ask starts with what was. The tables and the engine are in core (guides.ts, guided.ts).
//
// Opened from anywhere with openDetail(GUIDE, id): "all" for the list, a problem's id, one with its answers
// ("games?what=crash"), or "run" for the one still going. A step that goes to another page leaves the question behind it
// on every page (GuideBack), until it's answered or put away.

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import {
  answerWords, checksDone, checkWatch, fixSteps, guideCauses, guideFound, guideNeeds, guideOf, guideQuestion, guideRows, GUIDES, nextQuestion,
  type CheckRow, type Guide, type GuideAnswers, type GuideCause, type GuideChoice, type GuideDo, type GuideFacts, type GuideId, type GuideReads, type ReadId, type RigClient, type Watch,
} from "@rig/core";
import { reducedMotion } from "../appearance";
import { askAbout } from "../askAbout";
import { dateText } from "../dateText";
import { dropGuide, keepGuide, useGuideRuns, useGuideRun, type GuideRun } from "../guideStore";
import { useStep } from "../nav";
import { foundLine, useWatches, watchesChanged } from "../pages/chat/WatchCard";
import { useHere } from "../pages/logs/Recorder";
import { followLink } from "../pages/shared";
import { alertKindsOff, useActions, useApp, useAppSelector, useData, useTempText, useUI } from "../state";
import { Close, Icon } from "./common";
import { DetailSheet, openDetail, useDetail } from "./DetailSheet";
import { Fold } from "./Fold";
import { InlineStep } from "./InlineStep";
import { OpenButton, OpenCard } from "./InPlace";
import { Loading } from "./Loading";
import { OpenRow, OpenRows } from "./OpenRows";

/** The page name of this sheet, for openDetail. */
export const GUIDE = "guide";
/** openDetail's id for a problem with some of its questions answered already. */
export const guideLink = (id: GuideId, answers?: GuideAnswers) => (answers ? `${id}?${new URLSearchParams(answers)}` : id);
/** How long Rig watches, after something helped, before it says how it went. */
const WATCH_DAYS = 14;

export function GuideSheet() {
  return <Sheet key={useStep()} />;
}

function Sheet() {
  const [open, setOpen] = useDetail(GUIDE);
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const runs = useGuideRuns(pcId), run = runs[0] ?? null;
  if (!open) return null;
  const close = () => setOpen(null);
  const [id, given] = open.split("?");
  const running = id === "run" || id.startsWith("run:") ? run : null;
  const guide = guideOf(running?.guide ?? id);
  return (
    <Holder>
      {!guide ? <All onPick={setOpen} onClose={close} runs={runs} />
        : running ? <Try guide={guide} run={running} fixed={id === "run:yes"} onOpen={setOpen} onClose={close} />
          : <Start key={open} guide={guide} given={Object.fromEntries(new URLSearchParams(given))} onOpen={setOpen} onClose={close} />}
    </Holder>
  );
}

type Frame = Pick<ComponentProps<typeof DetailSheet>, "title" | "line" | "actions" | "onClose">;
const SetFrame = createContext<(f: Frame) => void>(() => {});

/** The one sheet every view is drawn in, so going from a question to the checks to what to try never slides it in again. */
function Holder({ children }: { children: ReactNode }) {
  const [frame, setFrame] = useState<Frame>({ title: "", onClose: () => {} });
  return <SetFrame.Provider value={setFrame}><DetailSheet {...frame}>{children}</DetailSheet></SetFrame.Provider>;
}
/** One view: its title, its line and its foot go to the sheet it's in, before anything is painted. */
function View({ title, line, actions, onClose, children }: Frame & { children: ReactNode }) {
  const set = useContext(SetFrame);
  useLayoutEffect(() => { set({ title, line, actions, onClose }); });
  return <>{children}</>;
}

/** What a view opens on: the keyboard follows what changed, since what was pressed is gone, and it starts at its top. As the sheet itself opens, its title takes the keyboard after this. */
function useHead<T extends HTMLElement>(view: string) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const body = ref.current?.closest(".detail-body"), at = document.activeElement;
    if (!body) return;
    body.scrollTop = 0;
    if (at === document.body || body.closest(".detail")!.contains(at)) ref.current!.focus({ preventScroll: true });
  }, [view]);
  return ref;
}

const Back = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => <button type="button" className="f-link fd-back" onClick={onClick}><Icon d="M12 4 6 10l6 6" />{children}</button>;

// ----- The list -----

function All({ runs, onPick, onClose }: { runs: GuideRun[]; onPick: (id: string) => void; onClose: () => void }) {
  const issues = useAppSelector((c) => c.pc.issues, Object.is);
  const { set } = useActions();
  const inUnit = useTempText();
  const kept = (useWatches() ?? []).filter((w) => w.id.startsWith("w-guide-") && w.state !== "stopped" && Date.now() - w.endsAt < WATCH_DAYS * 864e5);
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const going = runs.flatMap((run) => { const g = guideOf(run.guide); return g ? [{ run, g }] : []; });
  // Back from a problem, the button pressed is gone: the keyboard starts at the title again.
  useEffect(() => { if (document.activeElement === document.body) document.getElementById("detail-h")?.focus({ preventScroll: true }); }, []);
  return (
    <View title="What's wrong?" line="Pick what fits. Rig checks it, then gives you one thing to try at a time." onClose={onClose}>
      <div className="gd">
        {going.length > 0 && (
          <section aria-label="Still going">
            <OpenRows label="Still going">{going.map(({ run, g }) => <OpenRow key={g.id} title={`Carry on: ${lower(g.say)}`} line={inUnit(run.at < run.causes.length ? run.causes[run.at].step.title : "Everything was tried")} onOpen={() => { keepGuide(pcId, run); onPick("run"); }} />)}</OpenRows>
          </section>
        )}
        <OpenRows label="Problems">
          {GUIDES.map((g) => <OpenRow key={g.id} title={g.say} state={guideFound(g.id, issues) && <span className="gd-found">Rig found something</span>} onOpen={() => onPick(g.id)} />)}
        </OpenRows>
        <p className="gd-else muted">Something else? <button type="button" className="f-link" onClick={() => { onClose(); set({ palette: true }); }}>Search for it</button></p>
        {kept.length > 0 && (
          <section className="gd-kept" aria-labelledby="gd-kept-h">
            <h3 id="gd-kept-h">Rig is watching</h3>
            <ul>{kept.map((w) => <li key={w.id}><b>{w.label}</b><span>{w.result ? foundLine(w) : `Until ${day(w.endsAt)}, to see if it comes back`}</span></li>)}</ul>
          </section>
        )}
      </div>
    </View>
  );
}
const day = (t: number) => dateText(new Date(t), { month: "short", day: "numeric" });
const lower = (s: string) => `${s.charAt(0).toLowerCase()}${s.slice(1)}`;

// ----- The reads -----

/** How long one read may take before the check goes on without it. The PC's helper answers one at a time, so the last waits for the rest. */
const READ_MS = 45_000;
const READS: { [K in ReadId]: (c: RigClient, id: string) => Promise<GuideReads[K] | null> } = {
  history: (c, id) => c.history(id, "30d"),
  today: (c, id) => c.history(id, "24h"),
  events: (c, id) => c.events(id),
  running: async (c, id) => {
    const [processes, apps] = await Promise.all([c.processes(id).catch(() => null), c.runningApps ? c.runningApps(id).then((r) => r.apps, () => null) : null]);
    return { processes, apps };
  },
  network: async (c, id) => { const r = await c.checkNetwork?.(id); return r?.kind === "done" ? r.reading : null; },
  sleep: async (c, id) => (await c.sleepWake?.(id)) ?? null,
  devices: async (c, id) => { const r = await c.devices?.(id); return r?.kind === "done" ? r.read : null; },
  drivers: async (c, id) => { const r = await c.drivers?.(id); return r?.kind === "done" ? r.read : null; },
  crashes: async (c, id) => (await c.crashCauses?.(id)) ?? null,
  games: async (c, id) => (await c.gameReady?.(id)) ?? null,
  firmware: async (c, id) => (await c.firmware?.(id)) ?? null,
  space: async (c, id) => (await c.cleanupSizes?.(id)) ?? null,
  started: async (c, id) => (await c.bootedAt?.(id)) ?? null,
};

/** The reads a check needs, each started once as soon as it's known to be needed, so they run while the person reads the question. */
function useReads(needs: readonly ReadId[]): Omit<GuideFacts, "pc" | "now"> {
  const { client } = useActions();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const [got, setGot] = useState<Omit<GuideFacts, "pc" | "now">>({});
  const begun = useRef(new Set<ReadId>()), live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    for (const id of needs) {
      if (begun.current.has(id)) continue;
      begun.current.add(id);
      const put = (v: unknown) => { if (live.current) setGot((g) => (g[id] === undefined || g[id] === null ? { ...g, [id]: v } : g)); };
      const late = setTimeout(() => put(null), READ_MS);
      Promise.resolve().then((): Promise<unknown> => READS[id](client, pcId)).then((v) => put(v ?? null), () => put(null)).finally(() => clearTimeout(late));
    }
  }, [needs.join(), client, pcId]); // eslint-disable-line react-hooks/exhaustive-deps
  return got;
}

// ----- Questions, then the checks -----

/** A line's answer shows this long after the one before it, so a person can follow what's being ruled out. */
const LINE_MS = 160;
/** The last answer stays this long before what to try takes its place. */
const REST_MS = 700;

function Start({ guide, given, onOpen, onClose }: { guide: Guide; given: GuideAnswers; onOpen: (id: string) => void; onClose: () => void }) {
  const { pc } = useApp();
  const [answers, setAnswers] = useState<GuideAnswers>(given);
  const got = useReads(guideNeeds(guide, answers));
  const facts: GuideFacts = { ...got, pc, now: Date.now() };
  const next = nextQuestion(guide, facts, answers);
  const pick = (q: string, c: GuideChoice) => { if (c.to) onOpen(guideLink(c.to.guide, c.to.answers)); else setAnswers((a) => ({ ...a, [q]: c.id })); };
  // The question before this one, or the list.
  const answered = guide.questions.filter((q) => q.id in answers && !(q.id in given));
  const back = () => { const last = answered[answered.length - 1]; if (last) setAnswers(({ [last.id]: _, ...a }) => a); else onOpen("all"); };
  const head = useHead<HTMLHeadingElement>(next ? next.q.id : "checks");
  if (next) {
    return (
      <View title={guide.say} line={next.of > 1 ? `Question ${next.n} of ${next.of}` : "One question, then Rig checks"} onClose={onClose}>
        <Back onClick={back}>{answered.length ? "The question before" : "All problems"}</Back>
        <div className="gd">
          <h3 className="gd-h" ref={head} tabIndex={-1}>{next.q.ask}</h3>
          {next.choices === "reading" ? <Loading rows={4}>{`Looking on ${pc.name}…`}</Loading>
            : <OpenRows label={next.q.ask}>{next.choices.map((c) => <OpenRow key={c.id} title={c.say} onOpen={() => pick(next.q.id, c)} />)}</OpenRows>}
        </div>
      </View>
    );
  }
  return <Checks guide={guide} answers={answers} facts={facts} head={head} onBack={back} onOpen={onOpen} onClose={onClose} />;
}

function Checks({ guide, answers, facts, head, onBack, onOpen, onClose }: { guide: Guide; answers: GuideAnswers; facts: GuideFacts; head: React.RefObject<HTMLHeadingElement>; onBack: () => void; onOpen: (id: string) => void; onClose: () => void }) {
  const rows = guideRows(guide, facts, answers), all = checksDone(rows);
  const still = reducedMotion();
  // One line at a time, whichever is back: a slow read never holds up the lines under it.
  const [shown, setShown] = useState<readonly string[]>([]);
  const ready = rows.find((r) => r.state !== "reading" && !shown.includes(r.id))?.id;
  useEffect(() => {
    if (!ready || still) return;
    const t = setTimeout(() => setShown((ids) => [...ids, ready]), LINE_MS);
    return () => clearTimeout(t);
  }, [ready, still]);
  const done = all && (still || !ready);
  const latest = useRef({ rows, facts });
  latest.current = { rows, facts };
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => {
      const { facts: f, rows: r } = latest.current;
      keepGuide(f.pc.id, { guide: guide.id, answers, said: answerWords(guide, f, answers), rows: r, causes: guideCauses(guide, f, answers), at: 0, since: Date.now() });
      onOpen("run");
    }, still ? 0 : REST_MS);
    return () => clearTimeout(t);
  }, [done]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View title={guide.say} line={`Rig is only looking. Nothing on ${facts.pc.name} changes.`} onClose={onClose}>
      <Back onClick={onBack}>Change your answer</Back>
      <div className="gd" aria-busy={!done}>
        <h3 className="gd-h" ref={head} tabIndex={-1}>{done ? "Checked" : "Checking…"}</h3>
        <Rows rows={rows.map((r) => (still || shown.includes(r.id) ? r : { ...r, state: "reading", says: "" }))} />
      </div>
    </View>
  );
}

const STATE: Record<CheckRow["state"], string> = { reading: "Checking", ok: "Fine", look: "Points to something", quiet: "Doesn't say", unread: "Not read" };
const MARK: Record<CheckRow["state"], string> = { reading: "", ok: "M5.5 10.5 8.5 13.5 14.5 7", look: "", quiet: "M7 10h6", unread: "M7 10h6" };

function Rows({ rows }: { rows: CheckRow[] }) {
  const inUnit = useTempText(), here = useHere();
  return (
    <ul className="gd-checks" aria-label="What Rig checked">
      {rows.map((r) => (
        <li key={r.id} data-state={r.state}>
          <span className="gd-mark" role="img" aria-label={STATE[r.state]}>{MARK[r.state] && <Icon d={MARK[r.state]} />}</span>
          <b>{r.label}</b>
          <span className="gd-says">{r.state === "unread" && !here ? "Needs the Rig app there" : inUnit(r.says)}</span>
        </li>
      ))}
    </ul>
  );
}

// ----- One thing to try -----

function Try({ guide, run, fixed, onOpen, onClose }: { guide: Guide; run: GuideRun; fixed: boolean; onOpen: (id: string) => void; onClose: () => void }) {
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const [helped, setHelped] = useState<GuideCause | null>(fixed ? run.causes[run.at] ?? null : null);
  const [seeing, setSeeing] = useState(false);
  const inUnit = useTempText();
  const c = run.causes[run.at], before = run.causes[run.at - 1];
  const at = (n: number, skipped = (run.skipped ?? []).filter((id) => id !== run.causes[n]?.id)) => { setSeeing(false); keepGuide(pcId, { ...run, at: n, skipped, out: false }); };
  const head = useHead<HTMLHeadingElement>(helped ? "helped" : `${run.at}`);
  // It's open, so the question needn't follow them about.
  useEffect(() => { if (run.out) keepGuide(pcId, { ...run, out: false }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (helped) return <Helped guide={guide} run={run} cause={helped} head={head} onClose={() => { onClose(); dropGuide(pcId, guide.id); }} />;
  if (!c) return <Tried guide={guide} run={run} head={head} onBack={run.causes.length ? () => at(run.causes.length - 1) : undefined} onOpen={onOpen} onClose={onClose} />;
  const calm = !run.causes.some((x) => x.likely);
  const kind = c.likely ? (guide.id === "space" ? (run.at === 0 ? "Start here" : "Then") : run.at === 0 ? "Most likely" : "Also possible") : calm && run.at === 0 ? "Nothing Rig checked looks wrong, so start with what's most common" : "Worth trying";
  return (
    <View title={guide.say} line={`${run.at + 1} of ${run.causes.length} to try`} onClose={onClose}
      actions={<><span className="gd-ask" id="gd-ask">{c.step.ask ?? "Did that help?"}</span>
        <button type="button" className="btn ghost" onClick={() => at(run.at + 1, [...(run.skipped ?? []), c.id])}>Skip it</button>
        <button type="button" className="btn" aria-describedby="gd-ask" onClick={() => at(run.at + 1)}>No</button>
        <button type="button" className="btn" aria-describedby="gd-ask" onClick={() => setHelped(c)}>Yes</button></>}>
      <Back onClick={() => (run.at ? at(run.at - 1) : onOpen("all"))}>{run.at ? "The one before" : "All problems"}</Back>
      <div className="gd" key={run.at}>
        <section className="gd-cause">
          <p className="gd-kind">{kind}</p>
          <h3 className="gd-h" ref={head} tabIndex={-1}>{inUnit(c.title)}</h3>
          {/* The next thing to try for the same cause: its reason has been read. */}
          {c.why && before?.title !== c.title && <p className="fd-says">{inUnit(c.why)}</p>}
        </section>
        <Step key={c.id} c={c} run={run} guide={guide} />
        <section className="gd-more">
          <button type="button" className="f-link" aria-expanded={seeing} aria-controls="gd-checked" onClick={() => setSeeing(!seeing)}>What Rig checked<Icon d="m6 8 4 4 4-4" /></button>
          <Fold id="gd-checked" open={seeing}>
            <Rows rows={run.rows} />
            <button type="button" className="f-link" onClick={() => onOpen(guideLink(guide.id, run.answers))}>Check again</button>
          </Fold>
        </section>
      </div>
    </View>
  );
}

const labelOf = (d: GuideDo) => (d.kind === "open" ? d.link.label : d.label);

function Step({ c, run, guide }: { c: GuideCause; run: GuideRun; guide: Guide }) {
  const actions = useActions();
  const inUnit = useTempText();
  const pcId = useAppSelector((x) => x.pc.id, Object.is);
  const has = useAppSelector((x) => c.step.do?.kind !== "open" || !c.step.do.link.part || !!x.pc.parts?.[c.step.do.link.part], Object.is);
  const here = useHere(), canCard = here && !!actions.client.previewStep && !!actions.client.applyStep;
  const [open, setOpen] = useState(false);
  const d = c.step.do;
  const why = `You were checking "${guide.say}".`;
  // Where the step leads takes the person off the sheet, and the question goes with them.
  const go = () => {
    if (d?.kind !== "open") return;
    keepGuide(pcId, { ...run, out: true });
    const hash = location.hash;
    if (d.link.app) actions.set({ runningApp: d.link.app });
    // A dialog, or the page that's under it, needs the sheet out of the way. Another page has its own step of history.
    if (d.link.dialog) leave();
    followLink(d.link, actions);
    if (!d.link.dialog) setTimeout(() => { if (location.hash === hash) leave(); }, 50);
  };
  const cls = "btn primary";
  return (
    <section className="gd-step" aria-labelledby="gd-step-h">
      <h4 id="gd-step-h">{inUnit(c.step.title)}</h4>
      <p>{inUnit(c.step.detail)}</p>
      {c.step.lines && <ol>{c.step.lines.map((l) => <li key={l}>{l}</li>)}</ol>}
      {d?.kind === "open" && has && <button type="button" className={cls} onClick={go}>{labelOf(d)}</button>}
      {d?.kind === "review" && actions.client.caps.applyChanges && <button type="button" className={cls} onClick={() => void actions.review(fixSteps(d.fix), { by: "you", why })}>{d.label}</button>}
      {d?.kind === "card" && (canCard ? <OpenButton id="gd-card" className={cls} open={open} onToggle={() => setOpen(!open)}>{d.label}</OpenButton> : <p className="muted">{d.own}</p>)}
      {d?.kind === "card" && open && <OpenCard id="gd-card" className="gd-card"><InlineStep step={d.step} title={d.title} why={why} own={d.own} rigBuilt={d.rigBuilt} onClose={() => setOpen(false)} /></OpenCard>}
    </section>
  );
}
/** Shuts the sheet from a step inside it. */
const leave = () => openDetail(GUIDE, "");

// ----- The ends -----

function Helped({ guide, run, cause, head, onClose }: { guide: Guide; run: GuideRun; cause: GuideCause; head: React.RefObject<HTMLHeadingElement>; onClose: () => void }) {
  const { client } = useActions();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const inUnit = useTempText();
  // One that found the cause hasn't cleared it, so there's nothing to count yet.
  const back = cause.step.then ? null : guide.back?.(run.answers) ?? null;
  const [watch, setWatch] = useState<Watch | null>(null);
  const begun = useRef(false);
  useEffect(() => {
    if (begun.current || !back || !("watch" in back) || !client.addWatch) return;
    begun.current = true;
    const w = checkWatch({ what: back.watch, mode: "check", days: WATCH_DAYS, label: guide.say }, { id: `w-guide-${Math.random().toString(36).slice(2, 10)}`, machineId: pcId, now: Date.now() });
    if (typeof w !== "string") void client.addWatch(pcId, w).then((x) => { setWatch(x); watchesChanged(); }, () => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const stop = async () => { if (!watch) return; await client.stopWatch?.(pcId, watch.id); setWatch(null); watchesChanged(); };
  const after = cause.step.then ?? (watch ? `Rig watches for two weeks and tells you on ${day(watch.endsAt)} whether it came back.`
    : back && "alert" in back && !alertKindsOff().includes(back.alert) ? (back.alert === "drive-full" ? "Rig tells you when a drive fills up again." : "Rig tells you if a part gets too hot again.") : "If it comes back, start here again.");
  return (
    <View title={guide.say} onClose={onClose} actions={<button type="button" className="btn primary" onClick={onClose}>Done</button>}>
      <div className="gd">
        <section className="gd-cause">
          <h3 className="gd-h" ref={head} tabIndex={-1}>{cause.step.then ? "That's the cause, then" : "Good, that's sorted"}</h3>
          <p className="fd-says" role="status">{cause.step.then ? inUnit(after) : `${inUnit(cause.step.title)}: that did it. ${after}`}</p>
          {watch && <button type="button" className="f-link" onClick={() => void stop()}>Don't watch</button>}
        </section>
      </div>
    </View>
  );
}

function Tried({ guide, run, head, onBack, onOpen, onClose }: { guide: Guide; run: GuideRun; head: React.RefObject<HTMLHeadingElement>; onBack?: () => void; onOpen: (id: string) => void; onClose: () => void }) {
  const { ask } = useActions();
  const pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name }));
  const { answering } = useData("answering");
  const inUnit = useTempText();
  const tried = run.causes.filter((c) => !run.skipped?.includes(c.id)), skipped = run.causes.filter((c) => run.skipped?.includes(c.id));
  const go = () => {
    onClose();
    dropGuide(pc.id, guide.id);
    ask(inUnit(guideQuestion(guide, pc.name, run.said, run.rows, tried, skipped)), { fresh: true, about: [askAbout.finding({ id: `guide:${guide.id}`, title: guide.say })] });
  };
  return (
    <View title={guide.say} onClose={onClose} actions={<><button type="button" className="btn ghost" onClick={() => { dropGuide(pc.id, guide.id); onOpen(guide.id); }}>Start over</button><button type="button" className="btn primary" disabled={answering} onClick={go}>Ask Rig about it</button></>}>
      {onBack && <Back onClick={onBack}>The one before</Back>}
      <div className="gd">
        <section className="gd-cause">
          <h3 className="gd-h" ref={head} tabIndex={-1}>That's everything Rig can check by itself</h3>
          <p className="fd-says">Ask can look further. It starts with what you answered, what Rig read and what you tried, so you don't have to say it again.</p>
        </section>
        <List id="gd-tried-h" title="What you tried" causes={tried} />
        <List id="gd-skipped-h" title="What you skipped" causes={skipped} />
      </div>
    </View>
  );
}

function List({ id, title, causes }: { id: string; title: string; causes: GuideCause[] }) {
  const inUnit = useTempText();
  return causes.length ? <section className="fd-saw" aria-labelledby={id}><h3 id={id}>{title}</h3><ul>{causes.map((c) => <li key={c.id}>{inUnit(c.step.title)}</li>)}</ul></section> : null;
}

// ----- The question, on whatever page the step led to -----

export function GuideBack() {
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const run = useGuideRun(pcId);
  const { route } = useUI();
  const inUnit = useTempText();
  const guide = run && guideOf(run.guide), c = run?.causes[run.at];
  // Ask has its own box where this would be.
  if (!run?.out || !guide || !c || route === "chat") return null;
  const answer = (yes: boolean) => { keepGuide(pcId, { ...run, at: yes ? run.at : run.at + 1, out: false }); openDetail(GUIDE, yes ? "run:yes" : "run"); };
  return (
    <section className="gd-back" aria-label={`${guide.say}: ${inUnit(c.step.title)}`}>
      <button type="button" className="gd-back-what" onClick={() => openDetail(GUIDE, "run")}><b>{guide.say}</b><span>{c.step.ask ?? "Did that help?"}</span></button>
      <button type="button" className="btn sm" onClick={() => answer(false)}>No</button>
      <button type="button" className="btn sm" onClick={() => answer(true)}>Yes</button>
      <button type="button" className="dpop-x" aria-label="Put it away" title="Put it away. What's wrong? on Home keeps it." onClick={() => keepGuide(pcId, { ...run, out: false })}><Close /></button>
    </section>
  );
}

/** Opens the list of problems, from Home and search. */
export const openGuides = () => openDetail(GUIDE, "all");
