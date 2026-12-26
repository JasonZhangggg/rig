// Performance's Apps: what each app is using this moment, read again every two seconds while it's on screen, grouped the way
// Task Manager groups it (apps with a window, then the background). What the whole PC uses heads each column, and a cell is
// shaded by its share of it. An app Windows says isn't responding is first and marked. A row opens to the app's windows and
// what Rig can do about it: End this app, Lower priority and Back to normal, and Restart File Explorer for the taskbar.
// Windows' own processes, services and Rig itself say why Rig leaves them alone. Only in the Rig app on the PC itself.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent } from "react";
import { groupRunning, memText, rateText, RUNNING_EVERY_MS, shareText, type AppProcessAction, type RunningApp, type RunningRead, type RunningSort } from "@rig/core";
import { ReadFailed, readValue, useRead } from "../../reads";
import { useActions, useAppSelector, useStillPC, useUI } from "../../state";
import { pointerLed, useKept } from "../../nav";
import { Loading } from "../../components/Loading";
import { useHere } from "../logs/Recorder";
import { AppDetail } from "./AppDetail";
import { netWords } from "./places";

/** How many background rows show before "Show all". */
const BACKGROUND_ROWS = 8;
/** Windows fills memory on purpose, so only from here is it running short. */
const MEMORY_SHORT = 0.92;
/** A drive's cell is full at this rate: a busy SSD's everyday reading and writing, in KB/s. */
const DRIVE_FULL_KBPS = 100 * 1024;
type Totals = RunningRead["totals"];
/** The columns: what each says of an app and of the whole PC, and an app's share of all there is, 0 to 1. */
const COLS: { key: RunningSort; name: string; say: (a: RunningApp) => string; all: (t: Totals) => string; share: (a: RunningApp, t: Totals) => number }[] = [
  { key: "cpu", name: "Processor", say: (a) => shareText(a.cpu), all: (t) => `${Math.round(t.cpu)}%`, share: (a) => a.cpu / 100 },
  { key: "gpu", name: "Graphics", say: (a) => shareText(a.gpu ?? 0), all: (t) => (t.gpu == null ? "–" : `${Math.round(t.gpu)}%`), share: (a) => (a.gpu ?? 0) / 100 },
  { key: "memory", name: "Memory", say: (a) => memText(a.memMb), all: (t) => memText(t.memUsedMb), share: (a, t) => (t.memTotalMb ? a.memMb / t.memTotalMb : 0) },
  { key: "disk", name: "Drives", say: (a) => rateText(a.diskKBps), all: (t) => rateText(t.diskKBps), share: (a) => a.diskKBps / DRIVE_FULL_KBPS },
];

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

/** Whether what's running can be read here. Not on the website, or of another PC on the account. */
export function useCanRun() { const { client } = useActions(); return useHere() && !!client.runningApps; }

/** What's running, read every `everyMs` while something shows it. */
export function useRunning(everyMs = RUNNING_EVERY_MS) {
  const { client } = useActions(), can = useCanRun();
  return { can, from: useRead<RunningRead>("runningApps", can && ((id) => client.runningApps!(id)), { onChange: false, everyMs }) };
}

export function Apps() {
  const { set } = useActions();
  const pc = useStillPC();
  const ui = useUI();
  // With sensors of its own the network has its own place in the list.
  const hasNet = useAppSelector((c) => !!c.pc.readings?.some((r) => r.part === "network"), Object.is);
  const { can, from } = useRunning();
  const read = readValue(from), again = from.again;
  const live = useFresh(from.state === "read" ? from.at : 0, LIVE_MS);
  const [sort, setSort] = useKept<RunningSort>("running.sort", "cpu");
  const [open, setOpen] = useKept<string | null>("running.open", ui.runningApp);
  const [card, setCard] = useState<Card>(null);
  const [allBackground, setAllBackground] = useKept("running.all", false);
  // The row Slow or loud points at opens, here already or on the way in, and comes into view when it's read.
  const pointed = useRef<string | null>(null);
  useEffect(() => {
    if (ui.runningApp) { pointed.current = ui.runningApp; setOpen(ui.runningApp); set({ runningApp: null }); }
    if (!pointed.current || !read) return;
    const row = document.getElementById(`rn-${pointed.current}`);
    pointed.current = null;
    row?.scrollIntoView?.({ block: "center" });
  }, [read, ui.runningApp]); // eslint-disable-line react-hooks/exhaustive-deps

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
    <AppRow key={a.key} app={a} ended={a === gone} sort={sort} totals={read!.totals} open={open === a.key} onToggle={() => toggle(a.key)}
      card={card?.key === a.key ? card.action : null} onCard={(action) => setCard(action ? { key: a.key, action } : null)} onDone={again} />
  ));

  if (!can) return <p className="rn-away muted">{`This shows what each app on ${pc.name} is using now. It needs the Rig app open on ${pc.name}.`}</p>;
  if (!read) return from.state === "failed" ? <ReadFailed read={from} what="what's running" /> : <Loading rows={5} shape="event">Reading what's running…</Loading>;
  const background = ordered(grouped!.background), few = !allBackground, net = hasNet ? null : netWords(read.totals);
  return (
    <section className="rn" aria-labelledby="rn-apps-h">
      <div className="rn-cols">
        <h2 id="rn-apps-h">{`Apps (${grouped!.apps.length})`}</h2>
        <div className="rn-sorts" role="group" aria-label="Sort by">
          {COLS.map((c) => {
            const [n, unit] = /^([\d.,]+)\s?(\D+)$/.exec(c.all(read.totals))?.slice(1) ?? [c.all(read.totals), ""];
            return <button key={c.key} type="button" className="rn-col" aria-pressed={sort === c.key} onClick={() => setSort(c.key)}><b className={c.key === "memory" && read.totals.memUsedMb >= read.totals.memTotalMb * MEMORY_SHORT ? "is-look" : undefined}>{n}<small>{unit}</small></b> <span>{c.name}{sort === c.key && <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8 4 4 4-4" /></svg>}</span></button>;
          })}
        </div>
      </div>
      {from.state === "read" && (from.failed ? <p className="rn-state">Rig couldn't read it just now. Trying again…</p> : !live && <p className="rn-state">Reading…</p>)}
      <ul className="rn-list" aria-label="Apps" {...hold}>{rows(withGone(grouped!.apps, true))}</ul>
      <h2 className="rn-bg-h" id="rn-bg-h">Background ({grouped!.background.length})</h2>
      <ul className="rn-list" aria-labelledby="rn-bg-h" {...hold}>{rows(withGone(few ? background.slice(0, BACKGROUND_ROWS) : background, false))}</ul>
      {background.length > BACKGROUND_ROWS && <button type="button" className="f-link pf-more" onClick={() => setAllBackground(few)}>{few ? `Show all ${background.length}` : "Show fewer"}</button>}
      <p className="rn-foot faint">{net && <>Network {net}. </>}{read.processes} processes in all.</p>
    </section>
  );
}

/** The icon Windows shows for it, or where it gave none a plain one: a cog for a service, a window for the rest. */
function AppIcon({ app }: { app: RunningApp }) {
  if (app.icon) return <img className="rn-icon" src={app.icon} alt="" width={24} height={24} />;
  return <svg className="rn-icon is-plain" viewBox="0 0 24 24" width={24} height={24} aria-hidden="true">{app.service ? <><circle cx="12" cy="12" r="3" /><path d="M10.2 3.5h3.6l.5 2.3 1.9 1.1 2.3-.7 1.8 3.1-1.8 1.6v2.2l1.8 1.6-1.8 3.1-2.3-.7-1.9 1.1-.5 2.3h-3.6l-.5-2.3-1.9-1.1-2.3.7-1.8-3.1 1.8-1.6v-2.2L3.7 9.3l1.8-3.1 2.3.7 1.9-1.1z" /></> : <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M3.5 9h17M6.5 6.8h.01M9 6.8h.01" /></>}</svg>;
}

function AppRow({ app, sort, totals, open, ended, onToggle, card, onCard, onDone }: {
  app: RunningApp; sort: RunningSort; totals: Totals; open: boolean; ended?: boolean; onToggle: () => void;
  card: AppProcessAction | null; onCard: (a: AppProcessAction | null) => void; onDone: () => void;
}) {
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
        {/* Shaded by the root of its share, so a small one still shows beside one that takes most of it. */}
        {COLS.map((c) => <span key={c.key} className={`rn-cell${sort === c.key ? " is-on" : ""}`} aria-label={`${c.name} ${c.say(app)}`} style={{ "--share": Math.sqrt(Math.min(1, Math.max(0, c.share(app, totals)))).toFixed(3) } as CSSProperties}><span aria-hidden="true">{c.say(app)}</span></span>)}
      </button>
      {open && <AppDetail app={app} ended={!!ended} card={card} onCard={onCard} onDone={onDone} />}
    </li>
  );
}
