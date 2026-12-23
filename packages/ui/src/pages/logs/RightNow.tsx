// Logs' Right now view: what each app is using this moment, read again every two seconds while it's on screen, grouped
// the way Task Manager groups it (apps with a window, then the background). Each row has bars for the processor, memory,
// the drive and graphics, and a red "Not responding" chip when Windows says so. A row opens to the app's windows and
// what Rig can do about it: End this app (the usual card: no undo, anything unsaved is lost), Lower priority and Back to
// normal (with Undo), and Restart File Explorer for the taskbar. Windows' own processes, services and Rig itself say why
// Rig leaves them alone. Only in the Rig app on the PC itself.

import { useEffect, useMemo, useRef, useState, type FocusEvent } from "react";
import { APP_PROCESS_WORDS, appStep, appTitle, groupRunning, helperStep, leftAloneWhy, memText, rateText, RUNNING_EVERY_MS, RUNNING_SORTS, runningKind, shareText, shareTone, type AppProcessAction, type HelperStep, type PreviewReply, type RunningApp, type RunningRead, type RunningSort, type StepOutcome } from "@rig/core";
import { StepCard } from "../../components/change";
import { ReadFailed, readValue, useRead } from "../../reads";
import { useActions, useAppSelector, useMachineWord, useStillPC, useUI } from "../../state";
import { pointerLed, useKept } from "../../nav";
import { Loading } from "../../components/Loading";
import { LogsHead } from "./Head";
import { useHere } from "./Recorder";
import { OpenButton, OpenCard } from "../../components/InPlace";

/** How many background rows show before "Show all". */
const BACKGROUND_ROWS = 5;
/** A drive bar is full at this rate: a busy SSD's everyday reading and writing, in KB/s. */
const DRIVE_FULL_KBPS = 100 * 1024;

type Card = { key: string; action: AppProcessAction } | null;

/** An answer older than this isn't what the apps use now: it shows until the first fresh one, but it isn't called live. */
const LIVE_MS = 3 * RUNNING_EVERY_MS;

/** Whether something from `at` is younger than `ms`, said anew the moment it no longer is. */
function useFresh(at: number, ms: number): boolean {
  const [, look] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => look((n) => n + 1), Math.max(0, at + ms - Date.now()));
    return () => clearTimeout(t);
  }, [at, ms]);
  return Date.now() < at + ms;
}

export function RightNow() {
  const { client, set } = useActions();
  const pc = useStillPC();
  const ui = useUI();
  const here = useHere();
  const can = here && !!client.runningApps;
  const from = useRead<RunningRead>("runningApps", can && ((id) => client.runningApps!(id)), { onChange: false, everyMs: RUNNING_EVERY_MS });
  const read = readValue(from), again = from.again;
  const live = useFresh(from.state === "read" ? from.at : 0, LIVE_MS);
  const [sort, setSort] = useKept<RunningSort>("running.sort", "cpu");
  const [open, setOpen] = useKept<string | null>("running.open", ui.runningApp);
  const [card, setCard] = useState<Card>(null);
  const [allBackground, setAllBackground] = useKept("running.all", false);
  // The row Slow or loud pointed at opens once, and comes into view when it's read.
  useEffect(() => { if (ui.runningApp) set({ runningApp: null }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pointed = useRef(ui.runningApp);
  useEffect(() => {
    if (!pointed.current || !read) return;
    const row = document.getElementById(`rn-${pointed.current}`);
    pointed.current = null;
    row?.scrollIntoView?.({ block: "center" });
  }, [read]);

  // An app keeps its row while it's open, even once it's gone (ended), so its card can say what happened.
  const seen = useRef(new Map<string, RunningApp>());
  for (const a of read?.apps ?? []) seen.current.set(a.key, a);
  const grouped = useMemo(() => (read ? groupRunning(read.apps, sort) : null), [read, sort]);
  // While a row is open, or the pointer or the keyboard is in the list, the order holds still, so the row about to be
  // pressed doesn't move away. Picking what to sort by still sorts.
  const [over, setOver] = useState(false);
  const [keyed, setKeyed] = useState(false);
  const frozen = useRef<{ sort: RunningSort; keys: string[] } | null>(null);
  if (!(open || over || keyed) || frozen.current?.sort !== sort) frozen.current = null;
  if ((open || over || keyed) && !frozen.current && grouped) frozen.current = { sort, keys: [...grouped.apps, ...grouped.background].map((a) => a.key) };
  const hold = {
    onPointerEnter: () => setOver(true), onPointerLeave: () => setOver(false),
    onFocus: () => setKeyed(!pointerLed()), onBlur: (e: FocusEvent) => { if (!e.currentTarget.contains(e.relatedTarget)) setKeyed(false); },
  };
  const ordered = (list: RunningApp[]) => {
    const keys = frozen.current?.keys;
    if (!keys) return list;
    const at = (k: string) => { const i = keys.indexOf(k); return i < 0 ? keys.length : i; };
    return [...list].sort((a, b) => at(a.key) - at(b.key));
  };
  const gone = open && read && !read.apps.some((a) => a.key === open) ? seen.current.get(open) : undefined;

  const toggle = (key: string) => { setCard(null); setOpen(open === key ? null : key); };
  // An app that's gone stays in its own place in the list, as the same row, so its card keeps what it showed.
  const withGone = (list: RunningApp[], windowed: boolean) => (gone && (gone.windows.length > 0 && !gone.service) === windowed ? [...list, gone] : list);
  const rows = (list: RunningApp[]) => ordered(list).map((a) => (
    <AppRow key={a.key} app={a} ended={a === gone} sort={sort} memTotal={read?.totals.memTotalMb ?? 0} open={open === a.key} onToggle={() => toggle(a.key)}
      card={card?.key === a.key ? card.action : null} onCard={(action) => setCard(action ? { key: a.key, action } : null)} onDone={again} />
  ));

  if (!can) {
    return (
      <div className="page lg-page rn-page">
        <LogsHead />
        <p className="rn-away muted">{`Right now shows what each app on ${pc.name} is using this moment. It needs the Rig app open on ${pc.name}.`}</p>
      </div>
    );
  }
  const background = ordered(grouped?.background ?? []);
  const shownBackground = allBackground ? background : background.slice(0, BACKGROUND_ROWS);
  return (
    <div className="page lg-page rn-page">
      <LogsHead />
      {(read || from.state === "reading") && <Totals totals={read?.totals ?? NO_TOTALS} waiting={!read} />}
      <section className="rn-list-box" aria-labelledby="rn-apps-h">
        <div className="lg-ev-head">
          <h2 id="rn-apps-h" className="lg-h">Apps{grouped ? ` (${grouped.apps.length})` : ""}</h2>
          {from.state === "read" && (from.failed ? <span className="lv-badge">Rig couldn't read it just now. Trying again…</span>
            : live ? <span className="lv-badge on">Live, every 2 seconds</span> : <span className="lv-badge">Reading…</span>)}
        </div>
        {!read ? (from.state === "failed" ? <ReadFailed read={from} what="what's running" /> : <Loading rows={5} shape="event">Reading what's running…</Loading>) : (
          <>
            <div className="rn-cols" role="group" aria-label="Sort by">
              <span className="rn-col-app">App</span>
              {RUNNING_SORTS.map(([k, label]) => (
                <button key={k} type="button" className="rn-col" aria-pressed={sort === k} onClick={() => setSort(k)}>{label}</button>
              ))}
            </div>
            <ul className="rn-list" aria-label="Apps" {...hold}>
              {rows(withGone(grouped!.apps, true))}
            </ul>
            <h2 className="lg-h rn-bg-h" id="rn-bg-h">Background ({grouped!.background.length})</h2>
            <ul className="rn-list" aria-labelledby="rn-bg-h" {...hold}>
              {rows(withGone(shownBackground, false))}
            </ul>
            {grouped!.background.length > BACKGROUND_ROWS && (
              <button type="button" className="f-link lv-more" onClick={() => setAllBackground(!allBackground)}>{allBackground ? "Show fewer" : `Show all ${grouped!.background.length}`}</button>
            )}
            <p className="rn-foot faint">{`${read.processes} processes in all. Rig reads them as you see them in Task Manager; reading changes nothing.`}</p>
          </>
        )}
      </section>
    </div>
  );
}

const NO_TOTALS: RunningRead["totals"] = { cpu: 0, memUsedMb: 0, memTotalMb: 1, diskKBps: 0, gpu: 0, netDownKBps: 0, netUpKBps: 0 };

/** Windows fills memory on purpose, so half or two thirds in use is every day: amber only once it's running short. */
const memoryTone = (pct: number) => (pct >= 92 ? "bad" : pct >= 80 ? "warn" : "ok");

/** The whole PC at a glance, from the same read as the rows. */
function Totals({ totals: t, waiting }: { totals: RunningRead["totals"]; /** Not read yet: only the room is there, so the list under it doesn't move. */ waiting: boolean }) {
  const mem = t.memTotalMb > 0 ? (t.memUsedMb / t.memTotalMb) * 100 : null;
  const tiles: { name: string; fig: string; sub?: string; pct?: number; tone?: string }[] = [
    { name: "Processor", fig: shareText(t.cpu), pct: t.cpu },
    { name: "Memory", fig: mem == null ? memText(t.memUsedMb) : shareText(mem), sub: t.memTotalMb ? `${memText(t.memUsedMb)} of ${memText(t.memTotalMb)}` : undefined, ...(mem != null ? { pct: mem, tone: memoryTone(mem) } : {}) },
    { name: "Drive", fig: rateText(t.diskKBps), sub: "read and written" },
    ...(t.gpu != null ? [{ name: "Graphics", fig: shareText(t.gpu), pct: t.gpu }] : []),
    ...(t.netDownKBps != null ? [{ name: "Network", fig: `↓ ${rateText(t.netDownKBps)}`, sub: `↑ ${rateText(t.netUpKBps ?? 0)}` }] : []),
  ];
  return (
    <ul className={waiting ? "rn-totals is-waiting" : "rn-totals"} aria-label="The whole PC right now" aria-hidden={waiting || undefined}>
      {tiles.map((x) => (
        <li key={x.name} className="rn-tile">
          <span className="rn-tile-name">{x.name}</span>
          <b className="rn-tile-fig">{x.fig}</b>
          {x.pct != null && <span className="rn-meter" aria-hidden="true"><i className={`is-${x.tone ?? shareTone(x.pct)}`} style={{ width: `${Math.min(100, x.pct)}%` }} /></span>}
          {x.sub && <span className="rn-tile-sub">{x.sub}</span>}
        </li>
      ))}
    </ul>
  );
}

/** The letter tiles' colours, one per app by its program's name. */
const LETTER_TONES = ["t0", "t1", "t2", "t3", "t4"];
const toneOf = (s: string) => LETTER_TONES[[...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % LETTER_TONES.length];

/** The icon Windows shows for it, or its first letter on a coloured tile when Rig couldn't read one. */
function AppIcon({ app }: { app: RunningApp }) {
  if (app.icon) return <img className="rn-icon" src={app.icon} alt="" width={24} height={24} />;
  return <span className={`rn-icon rn-letter ${toneOf(app.exe.toLowerCase())}`} aria-hidden="true">{app.name.replace(/^microsoft\s+/i, "").charAt(0).toUpperCase()}</span>;
}

/** One measure in a row: the figure, with a thin bar under it. */
function Cell({ fig, pct, on, label }: { fig: string; pct: number; on: boolean; label: string }) {
  return (
    <span className={`rn-cell${on ? " is-on" : ""}`} aria-label={`${label} ${fig}`}>
      <span aria-hidden="true">{fig}</span>
      <span className="rn-meter" aria-hidden="true"><i className={`is-${shareTone(pct)}`} style={{ width: `${Math.max(pct > 0 ? 2 : 0, Math.min(100, pct))}%` }} /></span>
    </span>
  );
}

function AppRow({ app, sort, memTotal, open, ended, onToggle, card, onCard, onDone }: {
  app: RunningApp; sort: RunningSort; memTotal: number; open: boolean; ended?: boolean; onToggle: () => void;
  card: AppProcessAction | null; onCard: (a: AppProcessAction | null) => void; onDone: () => void;
}) {
  const kind = runningKind(app);
  const lowered = app.priority && app.priority !== "Normal";
  return (
    <li className={`rn-row${open ? " is-open" : ""}${app.hung && !ended ? " is-hung" : ""}${ended ? " is-gone" : ""}`} id={`rn-${app.key}`}>
      <button type="button" className="rn-main" aria-expanded={open} onClick={onToggle}>
        <span className="rn-who">
          <AppIcon app={app} />
          <span className="rn-name">
            <b>{app.name}</b>
            {ended ? <span className="chip quiet">Ended</span> : app.hung && <span className="chip bad">Not responding</span>}
            {!ended && lowered && <span className="chip no-dot rn-pri">{app.priority} priority</span>}
            {app.windows.length > 1 && <span className="rn-count faint">{app.windows.length} windows</span>}
          </span>
        </span>
        <Cell label="Processor" fig={shareText(app.cpu)} pct={app.cpu} on={sort === "cpu"} />
        <Cell label="Memory" fig={memText(app.memMb)} pct={memTotal ? (app.memMb / memTotal) * 100 : 0} on={sort === "memory"} />
        <Cell label="Drive" fig={rateText(app.diskKBps)} pct={(app.diskKBps / DRIVE_FULL_KBPS) * 100} on={sort === "disk"} />
        <Cell label="Graphics" fig={app.gpu != null ? shareText(app.gpu) : "0%"} pct={app.gpu ?? 0} on={sort === "gpu"} />
      </button>
      {open && <AppDetail app={app} kind={kind} ended={!!ended} card={card} onCard={onCard} onDone={onDone} />}
    </li>
  );
}

/** What opens under a row: the app's windows and processes, and what Rig can do about it. */
function AppDetail({ app, kind, ended, card, onCard, onDone }: {
  app: RunningApp; kind: ReturnType<typeof runningKind>; ended: boolean; card: AppProcessAction | null; onCard: (a: AppProcessAction | null) => void; onDone: () => void;
}) {
  const why = leftAloneWhy(kind);
  const lowered = app.priority === "Below normal" || app.priority === "Idle";
  const programs = [app.exe, ...(app.also ?? [])].join(", ");
  const act = (a: AppProcessAction, words: string, main?: boolean) => <OpenButton id="rn-card" open={card === a} className={main ? "btn sm primary" : "btn sm"} onToggle={() => onCard(card === a ? null : a)}>{words}</OpenButton>;
  return (
    <div className="rn-detail">
      {app.hung && !ended && (
        <p className="rn-hung-line"><span className="chip bad">Not responding</span>{`Windows says ${app.name} isn't responding. It may come back by itself in a minute. If it doesn't, end it.`}</p>
      )}
      <dl className="rn-facts">
        {app.windows.length > 0 && (
          <div className="rn-fact rn-windows"><dt>{app.windows.length === 1 ? "Window" : `${app.windows.length} windows`}</dt><dd><ul>{app.windows.map((w, i) => <li key={`${i}${w}`}>{w}</li>)}</ul></dd></div>
        )}
        <div className="rn-fact"><dt>Processes</dt><dd>{app.pids.length}</dd></div>
        <div className="rn-fact"><dt>Program</dt><dd>{programs}</dd></div>
        {app.priority && <div className="rn-fact"><dt>Priority</dt><dd>{app.priority}</dd></div>}
      </dl>
      {ended ? null : why && kind !== "explorer" ? <p className="rn-why faint">{why}</p> : (
        <div className="rn-acts">
          {kind === "explorer" ? (
            <>
              {act("restartExplorer", "Restart File Explorer…")}
              <span className="rn-why faint">{why}</span>
            </>
          ) : (
            <>
              {act("end", "End this app…", app.hung)}
              {/* The one that's open stays as Close, even once what it did would put the other in its place. */}
              {(card === "lower" || card === "normal" ? card === "normal" : lowered) ? act("normal", "Back to normal…") : act("lower", "Lower priority…")}
            </>
          )}
        </div>
      )}
      {card && <OpenCard id="rn-card"><AppCard key={card} step={appStep(app, card)} title={APP_PROCESS_WORDS[card].title(appTitle(app.exe))} why={`You chose to ${card === "end" ? "end" : card === "restartExplorer" ? "restart" : card === "lower" ? "lower the priority of" : "set back to normal"} ${card === "restartExplorer" ? "File Explorer" : app.name} from Right now.`} onClose={() => onCard(null)} onDone={onDone} /></OpenCard>}
    </div>
  );
}

/** The step's card: it reads as it opens, then waits for the person, like the drive rows' cards. */
function AppCard({ step, title, why, onClose, onDone }: { step: HelperStep; title: string; why: string; onClose: () => void; onDone: () => void }) {
  const { client, toast, refreshChanges } = useActions();
  const pc = useAppSelector((s) => ({ id: s.pc.id, name: s.pc.name }));
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const [steps, setSteps] = useState(false);
  const built = helperStep(step);
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const read = () => run("read the app", async () => {
    if (!client.previewStep || typeof built === "string") return;
    setOutcome(null);
    setPreview(await client.previewStep(pc.id, built, false));
  });
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void read(); } });
  if (steps) {
    return (
      <div className="rn-own">
        <p className="muted">To do it yourself: press Ctrl+Shift+Esc to open Task Manager, right-click the app, then choose End task, or Go to details and Set priority.</p>
        <button className="f-link" type="button" onClick={onClose}>Close</button>
      </div>
    );
  }
  return (
    <StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
      onRead={read}
      onApply={() => run("start this", async () => {
        if (preview?.outcome !== "ready" || !client.applyStep) return;
        setOutcome({ apply: await client.applyStep(pc.id, preview.nonce, { title, by: "you", why }) });
        await refreshChanges();
        onDone();
      })}
      onUndo={(force) => run("undo it", async () => {
        if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
        setOutcome({ ...outcome, undo: await client.undoStep(pc.id, outcome.apply.undo.id, force) });
        await refreshChanges();
        onDone();
      })}
      onDecline={onClose}
      onSteps={() => setSteps(true)} />
  );
}
