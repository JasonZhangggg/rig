import { useEffect, useId, useRef, useState } from "react";
import { checkChange, currentCommand, withoutOldGuard, driftLine, durationWords, fixSteps, measurable, measureChange, recipeDoes, settingStepOf, type AppliedStep, type ChangeCheck, type HistoryPoint, type Measure, type PCEvent, type MeasureLine, type Change, type CommandStep, type DiffRow, type HelperStep, type Issue, type OpenRevert, type PreviewReply, type RecipeStep, type StepOutcome } from "@rig/core";
import { DiffTable, StatusChip } from "../components/common";
import { namesLine, nativeNoUndo, recordRuns, RecipeCard, SetCards, StepCard, StepRecord, undoReach } from "../components/change";
import { copy } from "../components/Menu";
import { DetailSheet, useDetail } from "../components/DetailSheet";
import { PageRow, PageRows, PageSection } from "../components/PageList";
import { TURN_BACK_ON } from "../components/change/native";
import { Countdown } from "../components/change/Revert";
import { RollingNumber } from "../components/RollingNumber";
import { useActions, useAppSelector, useLatest, useMachineWord, useUI } from "../state";
import { Counts, type Filter } from "./changes/Counts";
import { NoChanges } from "./changes/Empty";
import { Loading } from "../components/Loading";
import { ReadFailed, useChangesRead } from "../reads";
import { bySeverity, issueGo } from "./shared";
import { dateText } from "../dateText";
import { whileShown } from "../whileShown";
import { useHere } from "./logs/Recorder";
import { useKept } from "../nav";
import { OpenButton, OpenCard } from "../components/InPlace";

type CommandApplied = Extract<AppliedStep, { step: CommandStep }>;

/** How many changes show before "Show all". */
const FIRST = 10;
/** The filter appears once there are this many changes to filter. */
const FILTER_AT = 6;

const stepsKey = (steps: readonly unknown[]) => JSON.stringify(steps);

const midnight = (t: number | Date) => new Date(t).setHours(0, 0, 0, 0);
const clock = (iso: string) => dateText(new Date(iso), { hour: "numeric", minute: "2-digit" });

/** "Today", "Yesterday", or the date in full. */
export function dayLabel(iso: string, now = new Date()) {
  const days = Math.round((midnight(now) - midnight(new Date(iso))) / 864e5);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return dateText(new Date(iso), { weekday: "long", month: "long", day: "numeric" });
}

export function Changes() {
  // What this page shows changes only when a change is made or a finding comes or goes, not with every reading.
  const { changes, issues, name } = useAppSelector((c) => ({ changes: c.data.changes, issues: c.pc.issues, name: c.pc.name }));
  const data = { changes }, pc = { issues, name };
  const [filter, setFilter] = useKept<Filter>("changes.filter", "all");
  const any = data.changes.length > 0;
  const read = useChangesRead();
  const list = data.changes.filter((c) => filter === "all" || c.status === filter);
  // A fix you undid shows once, as Redo on its change, not again here.
  const undone = new Set(data.changes.filter((c) => c.status === "undone").map((c) => stepsKey(c.applied.map((a) => a.step))));
  const fixes = bySeverity((pc.issues ?? []).filter((i) => i.fix?.length && !undone.has(stepsKey(fixSteps(i.fix)))));
  const rows = usePreviews(fixes);
  // The change a source in Ask pointed at, taken once: the list opens far enough to hold it, and its row opens.
  const ui = useUI();
  const { set } = useActions();
  const [cited] = useState(ui.changeAt);
  useEffect(() => { if (cited) set({ changeAt: null }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [all, setAll] = useKept("changes.all", false);
  const logRef = useRef<HTMLElement>(null);
  const arrived = useArrived(data.changes);
  const measures = useMeasures(data.changes);
  const checks = useChecks(data.changes);
  const back = useBackFromSheet();
  // A change or a waiting fix, open in its sheet by its id.
  const [open, setOpen] = useDetail("changes");
  useEffect(() => { if (cited) setOpen(cited); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const { reading, review } = useReview(back);
  const openFix = fixes.find((i) => `fix:${i.id}` === open), openChange = data.changes.find((c) => c.id === open);
  // The newest few, then the rest on request.
  const sorted = [...list].sort((a, b) => b.at.localeCompare(a.at));
  const shown = all ? sorted : sorted.slice(0, FIRST);
  const citedAt = cited ? sorted.findIndex((c) => c.id === cited) : -1;
  useEffect(() => { if (citedAt >= FIRST) setAll(true); }, [citedAt]);
  // A filter that would leave the list empty, like Undone after the last undo is redone, falls back to everything.
  useEffect(() => { if (filter !== "all" && (!list.length || data.changes.length < FILTER_AT)) setFilter("all"); }, [filter, list.length, data.changes.length]);
  return (
    <div className={`page pg-focus ch-page`}>
      <div className="page-head">
        <div><h1>Changes</h1></div>
      </div>
      <div className="ch-main">
        <OffForNow />
        {fixes.length > 0 && <Waiting fixes={fixes} rows={rows} reading={reading} onReview={review} onOpen={(i) => setOpen(`fix:${i.id}`)} />}
        {!any && (read.state === "read" ? <NoChanges quiet={fixes.length > 0} /> : read.state === "reading" ? <Loading>Reading the changes…</Loading>
          : <section aria-label="Recent changes"><ReadFailed read={read} what="the changes" /></section>)}
        {any && (
          <section ref={logRef} className="lr-sec ch-log" aria-labelledby="ch-log-h">
            <div className="lr-top">
              <h2 id="ch-log-h" className="mt-h">{filter === "applied" ? "Applied" : filter === "undone" ? "Undone" : "Recent changes"}</h2>
              {/* A short list needs no filter. */}
              {data.changes.length >= FILTER_AT && <Counts changes={data.changes} filter={filter} onFilter={(f) => { setFilter(f); setAll(false); }} />}
            </div>
            <PageRows label="Changes">{shown.map((c) => <Entry key={c.id} c={c} fresh={arrived.has(c.id) || c.id === cited} check={checks.get(c.id)} onOpen={() => setOpen(c.id)} />)}</PageRows>
            {sorted.length > FIRST && (
              <button type="button" className="f-link list-all ch-all" aria-expanded={all}
                onClick={() => { setAll(!all); if (all && logRef.current && logRef.current.getBoundingClientRect().top < 0) logRef.current.scrollIntoView({ block: "start" }); }}>
                {all ? "Show fewer" : `Show all ${sorted.length}`}
              </button>
            )}
          </section>
        )}
      </div>
      {openFix && <FixSheet i={openFix} rows={rows[openFix.id]} onReview={() => { setOpen(null); review(openFix); }} onClose={() => setOpen(null)} />}
      {openChange && <ChangeSheet key={openChange.id} c={openChange} measure={measures.get(openChange.id)} check={checks.get(openChange.id)} onClose={() => setOpen(null)} />}
    </div>
  );
}

/**
 * The title of the waiting fix whose sheet is open. When the sheet closes, focus goes back to that row's Review, or once
 * the fix is made, to Undo on its change, never to the page.
 */
function useBackFromSheet() {
  const opened = useRef<string | null>(null);
  const reviewing = useAppSelector((c) => !!c.ui.review);
  useEffect(() => {
    const title = opened.current;
    if (reviewing || title == null) return;
    opened.current = null;
    const a = document.activeElement;
    if (a && a !== document.body && a.tagName !== "MAIN") return;
    const page = document.querySelector(".ch-page");
    const back = [...(page?.querySelectorAll<HTMLButtonElement>(".lr-act .btn") ?? [])].find((b) => b.getAttribute("aria-label") === `Review: ${title}`)
      ?? page?.querySelector<HTMLButtonElement>(".ch-log .lr-act .btn[aria-label^='Undo: ']");
    back?.focus({ preventScroll: true });
  }, [reviewing]);
  return opened;
}

/** What each waiting fix would change, fetched once per set of fixes. */
function usePreviews(fixes: Issue[]) {
  const { client } = useActions();
  const pc = { id: useAppSelector((c) => c.pc.id) };
  const [rows, setRows] = useState<Record<string, DiffRow[]>>({});
  // The PC object is replaced on every live reading, so the preview keys on the fixes themselves.
  const ids = fixes.map((i) => i.id).join(" ");
  useEffect(() => {
    let live = true;
    for (const i of fixes) client.preview(pc.id, fixSteps(i.fix!)).then((r) => live && setRows((m) => ({ ...m, [i.id]: r }))).catch(() => {});
    return () => { live = false; };
  }, [client, pc.id, ids]); // eslint-disable-line react-hooks/exhaustive-deps
  return rows;
}

/** How far back the history is read to measure changes: the week before the oldest change it covers, and since. */
const MEASURE_FROM_DAYS = 30;

/**
 * A before-and-after for each applied change meant to lighten the PC, from the history Rig already keeps and the starts
 * Windows timed. The history is read once, and only when a change in the last few weeks needs it.
 */
export function useMeasures(changes: Change[]): ReadonlyMap<string, Measure> {
  const { client } = useActions();
  const { id, boots } = useAppSelector((c) => ({ id: c.pc.id, boots: c.pc.settings?.boots }));
  const word = useMachineWord();
  const [history, setHistory] = useState<{ id: string; points: HistoryPoint[] } | null>(null);
  const asked = useRef<string | null>(null);
  const since = Date.now() - (MEASURE_FROM_DAYS - 7) * 864e5;
  const wanted = changes.filter((c) => c.status === "applied" && Date.parse(c.at) >= since && measurable(c));
  const need = wanted.length > 0;
  useEffect(() => {
    // Once per visit to this PC's page: an undo and a redo don't read it again.
    if (!need || asked.current === id) return;
    asked.current = id;
    // Kept with the PC it's for, so a reply that comes after switching PCs is never shown on another.
    client.history(id, "30d").then((h) => setHistory({ id, points: h })).catch(() => { if (asked.current === id) asked.current = null; });
  }, [client, id, need]);
  if (!history || history.id !== id) return new Map();
  const now = Date.now();
  return new Map(wanted.map((c) => [c.id, measureChange(c, history.points, boots, now, word)]));
}

/** How far back changes are checked against Windows' logs: as far as the events Rig keeps go. */
const CHECK_FROM_DAYS = 30;

/** Whether Windows logged trouble after each applied change, from the events Rig already keeps, read once per visit to this PC. */
function useChecks(changes: Change[]): ReadonlyMap<string, ChangeCheck> {
  const { client } = useActions();
  const id = useAppSelector((c) => c.pc.id);
  const [events, setEvents] = useState<{ id: string; list: PCEvent[] } | null>(null);
  const asked = useRef<string | null>(null);
  const since = Date.now() - CHECK_FROM_DAYS * 864e5;
  const wanted = changes.filter((c) => c.status === "applied" && Date.parse(c.at) >= since);
  const need = wanted.length > 0;
  useEffect(() => {
    if (!need || asked.current === id) return;
    asked.current = id;
    client.events(id).then((list) => setEvents({ id, list })).catch(() => { if (asked.current === id) asked.current = null; });
  }, [client, id, need]);
  if (!events || events.id !== id) return new Map();
  const now = Date.now();
  return new Map(wanted.map((c) => [c.id, checkChange(c, events.list, now)]));
}

/** What Windows logged after a change, in one sentence, with what Rig found under it when there was trouble. */
function LogCheck({ check }: { check: ChangeCheck }) {
  return (
    <div className="ch-measure" role="group" aria-label="Windows' logs">
      <p className={check.status === "trouble" ? undefined : "muted"}>{check.text}</p>
      {check.lines.length > 0 && <ul className="ch-measure-lines">{check.lines.slice(0, 3).map((l) => <li key={l}>{l}</li>)}</ul>}
    </div>
  );
}

const measureLabel: Record<MeasureLine["key"], string> = { memory: "Memory in use when quiet", cpu: "Processor in the background", boot: "Time to the desktop" };
const measureValue = (l: MeasureLine, v: number) => (l.key === "boot" ? durationWords(v) : `${Math.round(v)}%`);

/** What Rig saw before and since a change, in one sentence, with the figures under it once it has them. */
export function BeforeAfter({ m }: { m: Measure }) {
  return (
    <div className="ch-measure" role="group" aria-label="Before and after">
      <p className={m.status === "done" ? undefined : "muted"}>{m.text}</p>
      {m.status === "done" && (
        <ul className="ch-measure-lines">
          {m.lines.map((l) => <li key={l.key}><span>{measureLabel[l.key]}</span> <RollingNumber value={[l.before, l.after]} format={([b, a]) => `${measureValue(l, b)} → ${measureValue(l, a)}`} /></li>)}
        </ul>
      )}
    </div>
  );
}

/** Changes made while the page is open, like a fix just approved in the review sheet: each lights up as it comes in. */
function useArrived(changes: Change[]): ReadonlySet<string> {
  const known = useRef<Set<string> | null>(null);
  const fresh = useRef(new Set<string>());
  if (!known.current) known.current = new Set(changes.map((c) => c.id));
  // Only one made just now: the record itself can arrive a moment after the page opens.
  const now = Date.now();
  for (const c of changes) {
    if (known.current.has(c.id)) continue;
    known.current.add(c.id);
    if (now - Date.parse(c.at) < 15_000) fresh.current.add(c.id);
  }
  return fresh.current;
}

/** Opens a waiting fix in the review sheet, and says while its settings are read. */
function useReview(opened: { current: string | null }) {
  const { set, go, ask, review } = useActions();
  const latest = useLatest();
  const [reading, setReading] = useState<string | null>(null);
  const open = (i: Issue) => {
    if (reading === i.id) return;
    if (!i.fix) { issueGo(i, latest().pc, { set, go, ask, review }); return; }
    setReading(i.id);
    opened.current = i.title;
    void review(fixSteps(i.fix), { by: "you", why: i.title }).finally(() => {
      setReading(null);
      if (!latest().ui.review) opened.current = null;
    });
  };
  return { reading, review: open };
}

/** Fixes Rig found but hasn't made. Review opens the review sheet; the row opens what Rig found and the before and after. */
function Waiting({ fixes, rows, reading, onReview, onOpen }: { fixes: Issue[]; rows: Record<string, DiffRow[]>; reading: string | null; onReview: (i: Issue) => void; onOpen: (i: Issue) => void }) {
  return (
    <PageSection id="ch-next-h" title={fixes.length === 1 ? "1 change waiting for you" : `${fixes.length} changes waiting for you`}>
      <PageRows label="Waiting for you">
        {/* A dot only when what's behind the change needs a look, as on Home; otherwise it's worth knowing. */}
        {fixes.map((i, n) => (
          <PageRow key={i.id} title={i.title} line={rows[i.id]?.length ? namesLine(rows[i.id].map((r) => r[0])) : "\u00a0"} look={i.severity === "warn" || i.severity === "bad"} onOpen={() => onOpen(i)}
            action={<button className={n ? "btn sm" : "btn sm primary"} type="button" aria-label={`Review: ${i.title}`} aria-disabled={reading === i.id || undefined} onClick={() => onReview(i)}>{reading === i.id ? "Reading settings…" : "Review"}</button>} />
        ))}
      </PageRows>
    </PageSection>
  );
}

function FixSheet({ i, rows, onReview, onClose }: { i: Issue; rows?: DiffRow[]; onReview: () => void; onClose: () => void }) {
  return (
    <DetailSheet title={i.title} onClose={onClose} actions={<button className="btn primary" type="button" onClick={onReview}>Review</button>}>
      <p className="ch-say">{i.body}</p>
      {rows?.length ? <div className="diff-wrap"><DiffTable rows={rows} /></div> : null}
    </DetailSheet>
  );
}

/**
 * Protections that are off because of a change made here, until each is back on. Keeping one off is a card of its own:
 * read, the typed word, then Windows' own prompt.
 */
function OffForNow() {
  const { openReverts, toggleChange } = useActions();
  const applied = useAppSelector((c) => c.data.changes.filter((x) => x.status === "applied").length);
  const [open, setOpen] = useState<OpenRevert[]>([]);
  const [keeping, setKeeping] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const look = () => void openReverts().then((o) => live && setOpen(o));
    look();
    const stop = whileShown(look, 15_000);
    return () => { live = false; stop(); };
  }, [openReverts, applied]);
  if (!open.length) return null;
  const refresh = () => openReverts().then(setOpen);
  const on = (id: string) => { setBusy(id); setKeeping(null); void toggleChange(id).then(refresh).finally(() => setBusy(null)); };
  return (
    <PageSection id="ch-off-h" title="Off for now">
      <PageRows label="Off for now">
        {open.map((r, n) => (
          <PageRow key={r.changeId} title={`${r.row.name} is off`} line={<Countdown dueAt={r.dueAt} kept={r.kept} />} wrap
            action={<>
              {(!r.kept || keeping === r.changeId) && <OpenButton id="ch-keep" className="btn ghost sm" disabled={busy === r.changeId} open={keeping === r.changeId} onToggle={() => setKeeping(keeping === r.changeId ? null : r.changeId)}>Keep it off…</OpenButton>}
              <button className={n ? "btn sm" : "btn sm primary"} type="button" disabled={busy === r.changeId} onClick={() => on(r.changeId)}>{busy === r.changeId ? "Working…" : TURN_BACK_ON}</button>
            </>} />
        ))}
      </PageRows>
      {open.filter((r) => r.changeId === keeping).map((r) => <OpenCard key={r.changeId} id="ch-keep"><KeepOff revert={r} onClose={() => setKeeping(null)} onDone={refresh} /></OpenCard>)}
    </PageSection>
  );
}

/** The person's second choice, as its own step card. Nothing from the chat can ask for it. */
function KeepOff({ revert, onClose, onDone }: { revert: OpenRevert; onClose: () => void; onDone: () => Promise<unknown> }) {
  const { client, toast } = useActions();
  const pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name }));
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  if (!client.previewKeepOff || !client.applyStep) return null;
  const step: HelperStep = { kind: "native", op: { name: "protectionKeep", id: revert.row.id } };
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so it still comes back on by itself. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  return (
    <div className="ch-keep">
      <StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
        onRead={() => run("read it", async () => { setOutcome(null); setPreview(await client.previewKeepOff!(pc.id, revert.changeId)); })}
        onApply={() => run("keep it off", async () => {
          if (preview?.outcome !== "ready") return;
          setOutcome({ apply: await client.applyStep!(pc.id, preview.nonce, { by: "you", why: "You chose to keep it off after Rig turned it off for a while." }) });
          await onDone();
        })}
        onUndo={() => undefined} onDecline={onClose} onSteps={onClose} />
    </div>
  );
}

/** The drifted steps of `c` that a newer applied change already ran again, by undo id. */
function madeAgain(c: Change, changes: readonly Change[]): Set<string> {
  const since = c.drift ? Date.parse(c.drift.at) : Infinity;
  const newer = changes.filter((x) => x.id !== c.id && x.status === "applied" && Date.parse(x.at) >= since);
  const runs = new Set(newer.flatMap((x) => x.applied.flatMap((a) => (a.step.kind === "command" ? [withoutOldGuard(a.step.cmd.run)] : []))));
  return new Set(c.applied.flatMap((a) => (a.step.kind === "command" && a.undo.kind === "command" && runs.has(withoutOldGuard(a.step.cmd.run)) ? [a.undo.id] : [])));
}

/** Whether this screen can make a change again: the Rig app on the PC itself, not the website or another PC. */
function useCanAgain(): boolean {
  const { client } = useActions();
  const here = useHere();
  return here && client.caps.applyChanges && !!client.previewStep && !!client.applyStep && !!client.undoStep;
}

/**
 * A change Windows put back after an update, made again from a new card: Rig reads the settings now and the person
 * approves again. Each step goes on its own card, since each was approved on its own. A card opened here stays to show
 * what happened, even once the change made again arrives.
 */
function MakeAgain({ c }: { c: Change }) {
  const changes = useAppSelector((s) => s.data.changes);
  const can = useCanAgain();
  const word = useMachineWord();
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const drifted = c.applied.filter((a): a is CommandApplied => a.step.kind === "command").filter((a) => c.drift?.steps.some((d) => d.undoId === a.undo.id));
  const done = madeAgain(c, changes);
  const shown = drifted.filter((a) => !done.has(a.undo.id) || opened.has(a.undo.id));
  if (!shown.length) return <p className="muted ch-drift">You made it again after the update.</p>;
  return (
    <div className="ch-drift">
      <p>{driftLine(c.drift!)}</p>
      {can ? shown.map((a) => (
        <AgainCard key={a.undo.id} step={{ ...a.step, cmd: currentCommand(a.step.cmd) }} title={c.title} place={drifted.length > 1 ? `${drifted.indexOf(a) + 1} of ${drifted.length}` : undefined}
          onOpen={() => setOpened((o) => new Set(o).add(a.undo.id))} />
      )) : <p className="muted">You can make it again from Rig on that {word}.</p>}
    </div>
  );
}

function AgainCard({ step, place, title, onOpen }: { step: CommandStep; place?: string; title: string; onOpen: () => void }) {
  const { client, toast, refreshChanges } = useActions();
  const pc = useAppSelector((s) => ({ id: s.pc.id, name: s.pc.name }));
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  return (
    <>
      <OpenButton id={id} open={open} onToggle={() => { if (!open) onOpen(); setOpen(!open); }}>Make it again…</OpenButton>
      {open && <OpenCard id={id}><StepCard step={step} preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges} place={place}
        onRead={() => run("read the current settings", async () => { setOutcome(null); setPreview(await client.previewStep!(pc.id, step, false)); })}
        onApply={() => run("make this change", async () => {
          if (preview?.outcome !== "ready") return;
          setOutcome({ apply: await client.applyStep!(pc.id, preview.nonce, { title, by: "you", why: "A Windows update put this back, so you made it again." }) });
          await refreshChanges();
        })}
        onUndo={(force) => run("undo this", async () => {
          if (outcome?.apply.outcome !== "applied") return;
          setOutcome({ ...outcome, undo: await client.undoStep!(pc.id, outcome.apply.undo.id, force) });
          await refreshChanges();
        })}
        onDecline={() => setOpen(false)} onSteps={() => setOpen(false)} /></OpenCard>}
    </>
  );
}

/** Whether a change has Undo (or Redo, once undone): not a fix that can't be put back, a protection, or a command whose undo can't run. */
export function canUndoOrRedo(c: Change): boolean {
  const commands = c.applied.filter((a): a is CommandApplied => a.step.kind === "command");
  if (c.applied.some((a) => a.step.kind === "native" && nativeNoUndo(a.step.op)) || protectionOf(c)) return false;
  return commands.length ? c.status === "applied" && commands.some((a) => undoReach(a.step.cmd, a.undo, recordRuns(a.step.cmd)).can) : true;
}

/**
 * An undone change the Windows settings page can make, as the settings to make again, so Redo opens them on cards that
 * read what they're set to now and wait for approval, as the first time did. Null for anything else, and once a newer
 * change has made the same settings again.
 */
function settingsToRedo(c: Change, changes: readonly Change[]): RecipeStep[] | null {
  if (c.status !== "undone" || !c.applied.length) return null;
  const steps = c.applied.map((a) => settingStepOf(a.step));
  if (steps.some((s) => !s)) return null;
  const runs = new Set(changes.filter((x) => x.id !== c.id && x.status === "applied" && x.at > c.at).flatMap((x) => x.applied.flatMap((a) => (a.step.kind === "command" ? [withoutOldGuard(a.step.cmd.run)] : []))));
  if (c.applied.every((a) => a.step.kind === "command" && runs.has(withoutOldGuard(a.step.cmd.run)))) return null;
  return steps as RecipeStep[];
}

const protectionOf = (c: Change) => c.applied.flatMap((a) => (a.step.kind === "native" && (a.step.op.name === "protection" || a.step.op.name === "protectionKeep") ? [a.step.op.name] : []))[0];

/** Who made a change and when, and anything about it that isn't as usual. */
function useEntry(c: Change) {
  const { client } = useActions();
  const commands = c.applied.filter((a): a is CommandApplied => a.step.kind === "command");
  const protection = protectionOf(c), canToggle = canUndoOrRedo(c);
  const drifted = c.status === "applied" && c.drift ? c.drift : undefined;
  const all = useAppSelector((s) => s.data.changes);
  const can = useCanAgain();
  const machine = useMachineWord();
  const again = drifted ? madeAgain(c, all) : undefined;
  const left = drifted ? drifted.steps.filter((d) => !again!.has(d.undoId)).length : 0;
  const redo = can && client.caps.applyChanges && !canToggle ? settingsToRedo(c, all) : null;
  const driftState = !drifted ? "" : !left ? "You made it again after the update." : `${driftLine(drifted)} ${can ? "Open it to make it again." : `You can make it again from Rig on that ${machine}.`}`;
  const state = drifted ? driftState : protection === "protectionKeep" ? "" : protection ? (c.status === "applied" ? "Off for now. Turn it back on under Off for now." : "Back on.")
    : c.status === "applied" ? (canToggle ? "" : "No undo.") : commands.length ? "Undone." : "Undone, and the old values are back.";
  const by = `${dayLabel(c.at)}, ${clock(c.at)}. By ${c.by === "you" ? "you" : "Rig"}.`;
  return { commands, drifted, canToggle: client.caps.applyChanges && canToggle, redo, line: `${by} ${state}`.trim(), by, state };
}

/** Undo, or Redo for one that's undone: from its row, and at the foot of its sheet. */
function UndoRedo({ c, canToggle, redo, onRedo, size = "btn sm ghost" }: { c: Change; canToggle: boolean; redo: RecipeStep[] | null; onRedo: () => void; size?: string }) {
  const { toggleChange } = useActions();
  const [busy, setBusy] = useState(false);
  const word = c.status === "applied" ? (busy ? "Undoing…" : "Undo") : busy ? "Redoing…" : "Redo";
  if (canToggle) return <button className={size} type="button" aria-label={busy ? undefined : `${word}: ${c.title}`} disabled={busy} onClick={() => { setBusy(true); void toggleChange(c.id).finally(() => setBusy(false)); }}>{word}</button>;
  return redo ? <button className={size} type="button" aria-haspopup="dialog" aria-label={`Redo: ${c.title}`} onClick={onRedo}>Redo…</button> : null;
}

function Entry({ c, fresh, check, onOpen }: { c: Change; fresh: boolean; check?: ChangeCheck; onOpen: () => void }) {
  const e = useEntry(c), { ask, toggleChange } = useActions();
  const [redoing, setRedoing] = useState<RecipeStep[] | null>(null);
  return (
    <>
      <PageRow title={c.title} menu={[c.title, () => [
          { label: "What changed", run: onOpen }, e.canToggle && { label: c.status === "applied" ? "Undo" : "Redo", run: () => void toggleChange(c.id) }, !e.canToggle && !!e.redo && { label: "Redo…", run: () => setRedoing(e.redo) },
          { label: "Ask about it", run: () => ask(`Tell me about this change: ${c.title}. What does it do, and should I keep it?`, { fresh: true }) }, "line", { label: "Copy", run: () => copy(`${c.title}\n${e.line}`) },
        ]]} line={<time dateTime={c.at}>{e.line}{check?.status === "trouble" ? " Windows logged trouble after it." : ""}</time>} wrap={!!e.drifted} fresh={fresh} tag={c.status === "undone" && <StatusChip status="undone" />} onOpen={onOpen}
        action={(e.canToggle || e.redo) && <UndoRedo c={c} canToggle={e.canToggle} redo={e.redo} onRedo={() => setRedoing(e.redo)} />} />
      {redoing && <RedoSheet c={c} steps={redoing} onClose={() => setRedoing(null)} />}
    </>
  );
}

/** A setting put back, made again on a card of its own, read and approved like the first time. */
function RedoSheet({ c, steps, onClose }: { c: Change; steps: RecipeStep[]; onClose: () => void }) {
  const why = "You chose Redo in Changes.";
  return (
    <DetailSheet title={c.title} onClose={onClose}>
      {steps.length === 1 ? <RecipeCard step={steps[0]} title={c.title} why={why} tidy onClose={onClose} />
        : <SetCards steps={steps} label={c.title} why={why} titleOf={(st) => recipeDoes(st).replace(/\.$/, "")} onClose={onClose} />}
    </DetailSheet>
  );
}

/** One change: why, what it did, what came of it, and what Undo can put back. */
function ChangeSheet({ c, measure, check, onClose }: { c: Change; measure?: Measure; check?: ChangeCheck; onClose: () => void }) {
  const e = useEntry(c);
  const [redoing, setRedoing] = useState<RecipeStep[] | null>(null);
  if (redoing) return <RedoSheet c={c} steps={redoing} onClose={onClose} />;
  return (
    <DetailSheet title={c.title} line={e.drifted ? e.by : e.line} onClose={onClose}
      actions={e.canToggle || e.redo ? <UndoRedo c={c} canToggle={e.canToggle} redo={e.redo} onRedo={() => setRedoing(e.redo)} size="btn" /> : undefined}>
      <div className="ch-sheet">
        {(c.why || c.result) && <p className="ch-say">{[c.why, c.result].filter(Boolean).join(" ")}</p>}
        {e.drifted && <MakeAgain c={c} />}
        {measure && <BeforeAfter m={measure} />}
        {check && <LogCheck check={check} />}
        {c.diff.length > 0 && <div className="diff-wrap"><DiffTable rows={c.diff} done={c.status} /></div>}
        {e.commands.map((a, i) => <StepRecord key={i} applied={a} />)}
      </div>
    </DetailSheet>
  );
}
