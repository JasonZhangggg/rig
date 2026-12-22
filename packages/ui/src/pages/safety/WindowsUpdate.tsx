// Windows Update, on the Safety tab under "Safe and up to date": a status line ("2 updates waiting, 1 needs a restart"),
// then three groups (packages/core/src/windowsUpdate.ts):
//   Waiting   each update on one line with a tick box, a coloured tag for its kind, its size and whether it needs a
//             restart. Install now installs the ticked ones on Rig's usual card (a restore point first, never a
//             restart), and Pause for 1 to 5 weeks pauses Windows Update the way Settings does. Hide on a row stops
//             Windows offering it; hidden ones fold away under Hidden, each with Show again.
//   Recent    a 30-day strip with each update and each serious crash on it, so an update right before trouble stands
//             out, then the updates themselves, newest first. One that came right before trouble (the same check the
//             Changes page makes after a change) says so in amber, and Uninstall… opens the red card with the reason.
// Every change reads first and runs only once approved. The list shows wherever the safety facts do; the buttons only in
// the Rig app on the PC itself.

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  agoWords, alreadyHave, alreadyPast, canUninstall, dayWords, KIND_LABEL, pausedUntil, preselected, restartWhen, updateShortTitle, sizeWords, troubleAfter, troubleMarks, updateName, updatesHead, waitingNow,
  windowsUpdateTitle, type PastUpdate, type PCEvent, type PreviewReply, type StepOutcome, type UpdateList, type UpdatesCheck, type WaitingUpdate, type WindowsUpdateOp,
} from "@rig/core";
import { StepCard } from "../../components/change";
import { Icon } from "../../components/common";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { useHere } from "../logs/Recorder";
import { useEvents } from "../Logs";
import { ago } from "../games/words";

/** How many updates and recent installs show before "Show all". */
const FIRST = 6;
/** The strip covers the last 30 days. */
const SPAN_DAYS = 30;
const D = 864e5;
const POLL_MS = 1500;

const RESTART = "M15.3 8.2A5.6 5.6 0 0 0 5 6.6M4.7 11.8A5.6 5.6 0 0 0 15 13.4M4.7 3.8v3h3M15.3 16.2v-3h-3";
const PAUSE = "M7.5 5v10M12.5 5v10";

const sameList = (a: UpdateList | undefined, b: UpdateList | undefined) => JSON.stringify(a) === JSON.stringify(b);

/** Windows Update's list: the safety facts' copy, or a fresher one read here, whichever was read last. */
function useUpdateList() {
  const facts = useAppSelector((c) => c.pc.security?.updates?.list, sameList);
  const restart = useAppSelector((c) => ({ pending: c.pc.security?.updates?.restartPending, since: c.pc.security?.updates?.restartSince }), (a, b) => a.pending === b.pending && a.since === b.since);
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const { client } = useActions();
  const [check, setCheck] = useState<UpdatesCheck | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const read = async (start?: "local" | "online") => {
    if (!client.windowsUpdates) return;
    setCheck((c) => ({ ...c, running: true }));
    try {
      let s = await client.windowsUpdates(pcId, start);
      if (!alive.current) return;
      setCheck(s);
      while (s.running) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        if (!alive.current) return;
        s = await client.windowsUpdates(pcId);
        if (!alive.current) return;
        setCheck(s);
      }
    } catch (e) {
      if (alive.current) setCheck({ running: false, error: e instanceof Error ? e.message : String(e) });
    }
  };
  const mine = check?.list;
  const list = !facts ? mine : !mine ? facts : mine.checkedAt >= facts.checkedAt ? mine : facts;
  return { list, restart, running: !!check?.running, error: check?.error, read, can: !!client.windowsUpdates };
}

type Open = { key: string; op: WindowsUpdateOp } | null;

export function WindowsUpdate() {
  const { list, restart, running, error, read, can: canRead } = useUpdateList();
  const name = useAppSelector((c) => c.pc.name, Object.is);
  const word = useMachineWord();
  const { client } = useActions();
  const here = useHere();
  const events = useEvents();
  const [open, setOpen] = useState<Open>(null);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [allWaiting, setAllWaiting] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [weeks, setWeeks] = useState(1);
  const started = useRef(false);
  const can = here && !!client.previewStep && !!client.applyStep;
  // In the app on the PC, read the list once when the facts don't have one yet (an older reading, or the first start).
  useEffect(() => {
    if (started.current || !here || !canRead || list) return;
    started.current = true;
    void read("local");
  });
  const now = Date.now();
  if (!list && !running && !(here && canRead)) return null;
  const head = updatesHead(list, now);
  const paused = pausedUntil(list, now);
  const waiting = list ? waitingNow(list) : [];
  // Drivers the PC has already, or has newer: Windows keeps offering them, so they show, but nothing waits.
  const past = list ? alreadyPast(list) : [];
  const installable = waiting.filter((u) => !u.settingsOnly);
  const chosen = picked ?? new Set(waiting.filter(preselected).map((u) => u.id));
  const ticked = installable.filter((u) => chosen.has(u.id));
  const shown = allWaiting ? waiting : waiting.slice(0, FIRST);
  const toggle = (id: string) => setPicked(new Set(chosen.has(id) ? [...chosen].filter((x) => x !== id) : [...chosen, id]));
  const openCard = (key: string, op: WindowsUpdateOp) => setOpen(open?.key === key ? null : { key, op });
  const card = (key: string) => open?.key === key && can && (
    <div className="wu-card"><UpdateCard op={open.op} onClose={() => setOpen(null)} onDone={() => { setPicked(null); void read("local"); }} /></div>
  );
  return (
    <section className="wu" aria-labelledby="wu-h">
      <div className="wu-top">
        <h2 id="wu-h" className="mt-h">Windows Update</h2>
        {list && <span className={head.tone === "ok" ? "chip ok" : head.tone === "look" ? "chip warn" : "chip quiet"}>{head.text}</span>}
      </div>
      <p className="wu-checked faint">
        {running && !(here && canRead) ? "Checking…" : list ? `Checked ${ago(list.checkedAt, now)}${list.online ? " with Microsoft" : ""}` : "Not checked yet"}
        {here && canRead && <> · <button type="button" className="f-link" aria-disabled={running || undefined} onClick={() => { if (!running) void read("online"); }}>{running ? "Checking…" : error ? "Try again" : list ? "Check again" : "Check now"}</button></>}
      </p>
      {error && !running && <p className="wu-line wu-error" role="status">{error}</p>}
      {restart.pending && (
        <p className="wu-restart"><Icon d={RESTART} /><span><b>Restart to finish</b> an update installed {restart.since ? agoWords(restart.since, now).toLowerCase() : "lately"}. {restartWhen(list)}</span></p>
      )}
      {paused && (
        <div className="wu-paused">
          <Icon d={PAUSE} />
          <span><b>Paused until {dayWords(paused, now)}.</b> <span className="faint">Windows installs nothing until then, security fixes included.</span></span>
          {can && !list?.managed && <button type="button" className="btn sm" aria-expanded={open?.key === "resume"} onClick={() => openCard("resume", { name: "windowsUpdate", action: "resume" })}>{open?.key === "resume" ? "Close" : "Resume now"}</button>}
        </div>
      )}
      {card("resume")}

      {list && (
        <>
          <h3 className="safety-sub wu-sub">Waiting <span className="wu-count">{waiting.length}</span></h3>
          {waiting.length === 0 ? <p className="faint wu-line">{past.length > 0 ? `Nothing this ${word} needs is waiting.` : `Nothing waiting. Windows has every update it offers this ${word}.`}</p> : (
            <ul className="wu-list" aria-label="Waiting updates">
              {shown.map((u) => (
                <WaitingRow key={u.id} u={u} can={can} checked={chosen.has(u.id)} onTick={() => toggle(u.id)}
                  hiding={open?.key === `hide:${u.id}`} onHide={() => openCard(`hide:${u.id}`, { name: "windowsUpdate", action: "hide", ids: [u.id] })} card={card(`hide:${u.id}`)} />
              ))}
            </ul>
          )}
          {waiting.length > FIRST && <button type="button" className="f-link wu-more" onClick={() => setAllWaiting(!allWaiting)}>{allWaiting ? "Show fewer" : `Show all ${waiting.length}`}</button>}
          {past.length > 0 && (
            <ul className="wu-list" aria-label={`Offered, and already on this ${word}`}>
              {past.map((u) => (
                <WaitingRow key={u.id} u={u} can={can} past
                  hiding={open?.key === `hide:${u.id}`} onHide={() => openCard(`hide:${u.id}`, { name: "windowsUpdate", action: "hide", ids: [u.id] })} card={card(`hide:${u.id}`)} />
              ))}
            </ul>
          )}
          {can && (waiting.length > 0 || !paused) && (
            <div className="wu-acts">
              {installable.length > 0 && (
                <button type="button" className={open?.key === "install" ? "btn sm" : "btn primary sm"} disabled={ticked.length === 0 && open?.key !== "install"} aria-expanded={open?.key === "install"}
                  onClick={() => openCard("install", { name: "windowsUpdate", action: "install", ids: ticked.map((u) => u.id) })}>
                  {open?.key === "install" ? "Close" : ticked.length === 0 ? "Tick an update to install" : `Install ${ticked.length === 1 ? "1 update" : `${ticked.length} updates`}`}
                </button>
              )}
              {!paused && !list.managed && (
                <span className="wu-pause">
                  <span className="faint" id="wu-weeks">Pause for</span>
                  <span className="seg" role="group" aria-labelledby="wu-weeks">
                    {[1, 2, 3, 4, 5].map((w) => <button key={w} type="button" aria-pressed={weeks === w} onClick={() => setWeeks(w)}>{w}</button>)}
                  </span>
                  <span className="faint">{weeks === 1 ? "week" : "weeks"}</span>
                  <button type="button" className="btn sm" aria-expanded={open?.key === "pause"} onClick={() => openCard("pause", { name: "windowsUpdate", action: "pause", weeks })}>{open?.key === "pause" ? "Close" : "Pause…"}</button>
                </span>
              )}
            </div>
          )}
          {open?.key === "install" && <div className="wu-card"><UpdateCard op={open.op} installing={ticked} onClose={() => setOpen(null)} onDone={() => { setPicked(null); void read("local"); }} /></div>}
          {card("pause")}
          {list.hidden.length > 0 && (
            <div className="wu-hidden">
              <button type="button" className="f-link" aria-expanded={showHidden} onClick={() => setShowHidden(!showHidden)}>{showHidden ? "Hide the hidden ones" : `Hidden: ${list.hidden.length}`}</button>
              {showHidden && (
                <ul className="wu-list" aria-label="Hidden updates">
                  {list.hidden.map((u) => (
                    <WaitingRow key={u.id} u={u} can={can} hidden hiding={open?.key === `unhide:${u.id}`}
                      onHide={() => openCard(`unhide:${u.id}`, { name: "windowsUpdate", action: "unhide", ids: [u.id] })} card={card(`unhide:${u.id}`)} />
                  ))}
                </ul>
              )}
            </div>
          )}

          <Recent list={list} events={events} now={now} can={can} open={open} openCard={openCard} card={card} />
        </>
      )}
      {!can && list && <p className="faint wu-note">Installing, pausing and uninstalling work from the Rig app on {name}.</p>}
    </section>
  );
}

/** One update on the waiting or hidden list: a tick box, its tag, a short title, then size and restart in grey. `past`: the PC has it already, or a newer one. */
function WaitingRow({ u, can, checked, onTick, hidden, past, hiding, onHide, card }: { u: WaitingUpdate; can: boolean; checked?: boolean; onTick?: () => void; hidden?: boolean; past?: boolean; hiding: boolean; onHide: () => void; card: ReactNode }) {
  const label = updateName(u);
  return (
    <li className="wu-item" data-kind={u.kind}>
      {!hidden && !past && can && !u.settingsOnly ? <input type="checkbox" className="wu-tick" checked={!!checked} onChange={onTick} aria-label={`Install ${label}`} /> : <span className="wu-tick-gap" aria-hidden="true" />}
      <div className="wu-main">
        <span className="wu-title" title={u.title}>{updateShortTitle(u.title)}</span>
        <span className="wu-meta">
          <span className="wu-tag" data-kind={u.kind}>{KIND_LABEL[u.kind]}</span>
          {u.kb && <span>KB{u.kb}</span>}
          {past && <span>{alreadyHave(u) === "same" ? "You have this one" : "You have a newer one"}</span>}
          {!past && sizeWords(u.bytes) && <span>{sizeWords(u.bytes)}</span>}
          {!past && u.restart && <span className="wu-needs"><Icon d={RESTART} />Restart</span>}
          {!past && u.settingsOnly && <span className="wu-own">Install from Settings</span>}
        </span>
      </div>
      {can && <button type="button" className="btn sm wu-hide" aria-expanded={hiding} aria-label={hiding ? `Close ${hidden ? "show again" : "hide"} ${label}` : `${hidden ? "Show again" : "Hide"} ${label}`} onClick={onHide}>{hiding ? "Close" : hidden ? "Show again" : "Hide"}</button>}
      {card}
    </li>
  );
}

/** Recent updates: the strip of the last 30 days, then each update, newest first, the one before trouble marked. */
function Recent({ list, events, now, can, open, openCard, card }: { list: UpdateList; events: PCEvent[] | null; now: number; can: boolean; open: Open; openCard: (key: string, op: WindowsUpdateOp) => void; card: (key: string) => ReactNode }) {
  const [all, setAll] = useState(false);
  const recent = list.recent;
  if (recent.length === 0) return null;
  const trouble = new Map(recent.map((u) => [u, troubleAfter(u, events, now)]));
  const shown = all ? recent : recent.slice(0, FIRST);
  return (
    <>
      <h3 className="safety-sub wu-sub">Recent updates</h3>
      <Strip recent={recent} trouble={trouble} events={events} now={now} />
      <ol className="wu-recent" aria-label="Recent updates, newest first">
        {shown.map((u) => {
          const lines = trouble.get(u) ?? [];
          const key = `uninstall:${u.kb}`;
          const removable = can && canUninstall(u, now);
          return (
            <li key={`${u.at}:${u.title}`} className="wu-past" data-trouble={lines.length > 0 || undefined} data-ok={u.ok}>
              <span className="wu-when">{agoWords(u.at, now)}</span>
              <div className="wu-main">
                <span className="wu-title" title={u.title}>{updateShortTitle(u.title)}</span>
                <span className="wu-meta">
                  <span className="wu-tag" data-kind={u.kind}>{KIND_LABEL[u.kind]}</span>
                  {u.kb && <span>KB{u.kb}</span>}
                  {!u.ok && <span className="chip bad">Failed</span>}
                  {u.removed && <span className="chip quiet">{u.removed === "restart" ? "Uninstalled, restart to finish" : "Uninstalled"}</span>}
                  {lines.length > 0 && <span className="chip warn">Before trouble</span>}
                </span>
                {lines.length > 0 && <ul className="wu-trouble" aria-label={`After ${updateName(u)}`}>{lines.map((l) => <li key={l}>{l}</li>)}</ul>}
              </div>
              {(removable || open?.key === key) && (
                <button type="button" className="btn sm wu-hide" aria-expanded={open?.key === key} aria-label={open?.key === key ? `Close uninstall KB${u.kb}` : `Uninstall KB${u.kb}`} onClick={() => openCard(key, { name: "windowsUpdate", action: "uninstall", kb: u.kb! })}>
                  {open?.key === key ? "Close" : "Uninstall…"}
                </button>
              )}
              {open?.key === key && can && !u.removed && <UninstallWhy u={u} lines={lines} />}
              {card(key)}
            </li>
          );
        })}
      </ol>
      {recent.length > FIRST && <button type="button" className="f-link wu-more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${recent.length}`}</button>}
    </>
  );
}

/** Why someone would uninstall this one, before the red card: what Windows logged after it, and what an uninstall does. */
function UninstallWhy({ u, lines }: { u: PastUpdate; lines: string[] }) {
  return (
    <div className="wu-why" role="region" aria-label={`Why uninstall ${updateName(u)}`}>
      <ul className="wu-facts">
        {lines.length > 0
          ? <li className="wu-fact is-warn">The trouble above came after it, which doesn't prove it caused it. If it stops once this is gone, hide the update when Windows offers it again.</li>
          : <li className="wu-fact">Windows' logs show no crash after it. Uninstall it only if something broke when it came.</li>}
      </ul>
    </div>
  );
}

/**
 * The last 30 days as a strip: a tick for each update (filled for security and fixes, hollow for one that failed) and a
 * red dot for each serious crash. An update with trouble after it gets an amber band over the week that followed.
 */
function Strip({ recent, trouble, events, now }: { recent: PastUpdate[]; trouble: Map<PastUpdate, string[]>; events: PCEvent[] | null; now: number }) {
  const from = now - SPAN_DAYS * D;
  const x = (t: number) => `${Math.min(100, Math.max(0, ((t - from) / (now - from)) * 100)).toFixed(2)}%`;
  const crashes = troubleMarks(events, from);
  const marks = recent.filter((u) => u.at >= from);
  return (
    <figure className="wu-strip" aria-label={`The last ${SPAN_DAYS} days: ${marks.length} updates and ${crashes.length} crashes or sudden stops`}>
      <div className="wu-track">
        {[7, 14, 21].map((d) => <i key={d} className="wu-week" style={{ left: x(now - d * D) }} />)}
        {marks.filter((u) => (trouble.get(u) ?? []).length > 0).map((u) => (
          <i key={`band:${u.at}`} className="wu-band" style={{ left: x(u.at), width: `calc(${x(Math.min(now, u.at + 7 * D))} - ${x(u.at)})` }} />
        ))}
        {marks.map((u) => (
          <i key={`u:${u.at}:${u.title}`} className="wu-tickmark" data-kind={u.kind} data-ok={u.ok} data-trouble={(trouble.get(u) ?? []).length > 0 || undefined} style={{ left: x(u.at) }} title={`${updateName(u)}, ${dayWords(u.at, now)}`} />
        ))}
        {crashes.map((c) => <i key={`c:${c.at}`} className="wu-crash" style={{ left: x(c.at) }} title={`${c.word[0].toUpperCase()}${c.word.slice(1)}, ${dayWords(c.at, now)}`} />)}
      </div>
      <figcaption className="wu-axis faint">
        <span>{SPAN_DAYS} days ago</span>
        <span className="wu-key"><i className="wu-key-update" />Update{crashes.length > 0 && <> <i className="wu-key-crash" />Crash or sudden stop</>}</span>
        <span>Today</span>
      </figcaption>
    </figure>
  );
}

/** What the person chose, for the changes log's why. */
const WHY: Record<WindowsUpdateOp["action"], string> = {
  install: "install Windows updates", hide: "hide a Windows update", unhide: "show a hidden Windows update again",
  pause: "pause Windows updates", resume: "resume Windows updates", uninstall: "uninstall a Windows update",
};

/** Rig's card for a Windows Update step: it reads as it opens, then waits for the person. */
function UpdateCard({ op, installing, onClose, onDone }: { op: WindowsUpdateOp; installing?: WaitingUpdate[]; onClose: () => void; onDone: () => void }) {
  const { client, toast, refreshChanges } = useActions();
  const pc = useAppSelector((s) => ({ id: s.pc.id, name: s.pc.name }));
  const word = useMachineWord();
  const step = { kind: "native" as const, op };
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const [since, setSince] = useState<number | null>(null);
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const look = () => run("read it", async () => {
    setOutcome(null);
    setPreview(await client.previewStep!(pc.id, step, false));
  });
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void look(); } });
  const why = `You chose to ${WHY[op.action]} from the Safety tab.`;
  return (
    <>
      <StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
        onRead={look}
        onApply={() => run(op.action === "install" ? "install them" : "do it", async () => {
          if (preview?.outcome !== "ready" || !client.applyStep) return;
          setSince(Date.now());
          try {
            setOutcome({ apply: await client.applyStep(pc.id, preview.nonce, { title: windowsUpdateTitle(op), by: "you", why }) });
          } finally { setSince(null); }
          await refreshChanges();
          onDone();
        })}
        onUndo={(force) => run("undo this", async () => {
          if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
          setOutcome({ ...outcome, undo: await client.undoStep(pc.id, outcome.apply.undo.id, force) });
          await refreshChanges();
          onDone();
        })}
        onDecline={onClose} onSteps={onClose} />
      {since != null && <Working op={op} updates={installing ?? []} since={since} />}
    </>
  );
}

/** While Windows works: an install's updates with a moving bar and the minutes so far, since Windows gives no share done. */
function Working({ op, updates, since }: { op: WindowsUpdateOp; updates: WaitingUpdate[]; since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  const min = Math.floor((now - since) / 60_000);
  const what = op.action === "install" ? `Downloading and installing ${updates.length === 1 ? "1 update" : `${updates.length} updates`}` : op.action === "uninstall" ? `Removing KB${op.kb}` : "Working";
  return (
    <div className="wu-working" role="status" aria-live="polite">
      <div className="wu-working-bar" aria-hidden="true"><i /></div>
      <p className="wu-line"><b>{what}…</b> <span className="faint">{min < 1 ? "Just started" : `${min} min so far`}. {op.action === "install" ? "It can take 10 to 30 minutes. Keep Rig open; you can keep working." : "Keep Rig open."}</span></p>
      {op.action === "install" && updates.length > 0 && (
        <ul className="wu-going" aria-label="Updates being installed">
          {updates.map((u) => <li key={u.id}><span className="wu-tag" data-kind={u.kind}>{KIND_LABEL[u.kind]}</span> {updateName(u)} <span className="faint">{sizeWords(u.bytes)}</span></li>)}
        </ul>
      )}
    </div>
  );
}
