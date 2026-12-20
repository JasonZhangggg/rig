// Restore points, on the Safety tab under "If something goes wrong": whether System Protection is on for the drive
// Windows is on, a small meter of the space restore points use against their limit, and a timeline of them, newest
// first, each with what made it and, for Rig's own, the changes it stands behind (packages/core/src/restorePoints.ts).
//
// Three things to do, each on Rig's usual card (it reads first and runs only once approved): Make one now, Turn on
// System Protection when it's off, and, under each point, Roll back: numbered steps that say what a roll back does, then
// Open System Restore, which only opens Windows' own window. Rig never rolls back by itself. The list shows wherever the
// safety facts do; the buttons only in the Rig app on the PC itself.

import { useEffect, useRef, useState } from "react";
import {
  changesAfter, changesFor, OPEN_RESTORE_WORDS, pointSource, pointWhen, POINT_SOURCE_LABEL, RESTORE_POINT_WORDS, rollbackFacts, rollbackSteps, spaceWords, waitLine,
  type Change, type HelperStep, type PreviewReply, type RestorePointFacts, type RestorePointItem, type StepOutcome,
} from "@rig/core";
import { StepCard } from "../../components/change";
import { useActions, useAppSelector, useData, useMachineWord } from "../../state";
import { useHere } from "../logs/Recorder";

/** How many restore points show before "Show all". */
const FIRST = 5;

/** Each fact's look on the roll back panel, written out in full so the stylesheet check sees each class. */
const factClass = { warn: "rp-fact is-warn", ok: "rp-fact is-ok", info: "rp-fact is-info" } as const;

/** The drive Windows is on, as the storage map knows it, or C:. */
const useSystemDrive = () => useAppSelector((c) => c.pc.drives?.filter((d) => d.system).flatMap((d) => d.volumes.map((v) => /^[A-Z]:/i.exec(v)?.[0].toUpperCase())).find(Boolean) ?? "C:", Object.is);

const sameFacts = (a: RestorePointFacts | undefined, b: RestorePointFacts | undefined) => JSON.stringify(a) === JSON.stringify(b);

export function RestorePoints() {
  const r = useAppSelector((c) => c.pc.security?.recovery?.restorePoints, sameFacts);
  const name = useAppSelector((c) => c.pc.name, Object.is);
  const { changes } = useData("changes");
  const { client } = useActions();
  const sys = useSystemDrive();
  const here = useHere();
  const word = useMachineWord();
  const [open, setOpen] = useState<"make" | "turnOn" | null>(null);
  const [back, setBack] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  // An older helper reads only how many there are; the row above already says that.
  if (!r?.points && !r?.drives) return null;
  const can = here && !!client.previewStep && !!client.applyStep;
  const on = r.drives?.find((d) => d.drive === sys)?.on;
  const points = r.points ?? [];
  const shown = all ? points : points.slice(0, FIRST);
  const wait = on ? waitLine(r) : null;
  const now = Date.now();
  return (
    <section className="rp" aria-labelledby="rp-h">
      <div className="rp-top">
        <h2 id="rp-h" className="mt-h">Restore points</h2>
        {on != null && <span className={on ? "chip ok" : "chip warn"}>System Protection {on ? "on" : "off"} for {sys}</span>}
      </div>
      {r.space && <Space r={r} drive={sys} />}
      <div className="rp-acts">
        {on === false && (can
          ? <button type="button" className="btn primary sm" aria-expanded={open === "turnOn"} onClick={() => setOpen(open === "turnOn" ? null : "turnOn")}>Turn on System Protection…</button>
          : <p className="faint rp-line">Turn it on in Start, Create a restore point, Configure.</p>)}
        {on === true && !wait && can && <button type="button" className="btn sm" aria-expanded={open === "make"} onClick={() => setOpen(open === "make" ? null : "make")}>Make one now</button>}
        {wait && <p className="faint rp-line">{wait}</p>}
      </div>
      {open && can && (
        <div className="rp-card">
          <PointCard step={{ kind: "native", op: { name: "restorePoint", action: open } }} title={RESTORE_POINT_WORDS[open].done}
            why={open === "make" ? "You chose to make a restore point from the Safety tab." : "You chose to turn on System Protection from the Safety tab."}
            onClose={() => setOpen(null)} />
        </div>
      )}
      {points.length > 0 ? (
        <ol className="rp-list" aria-label="Restore points, newest first">
          {shown.map((p) => (
            <Point key={p.seq} p={p} now={now} changes={changes} can={can} word={word} open={back === p.seq} onOpen={() => setBack(back === p.seq ? null : p.seq)} />
          ))}
        </ol>
      ) : <p className="faint rp-line">{on === false ? `No restore points: Windows makes none while System Protection is off for ${sys}.` : "No restore points yet."}</p>}
      {points.length > FIRST && <button type="button" className="f-link rp-more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${points.length}`}</button>}
      <p className="faint rp-note">
        {can ? "Windows deletes the oldest ones by itself when their space runs out. Rig never rolls back by itself." : `Making one and rolling back work from the Rig app on ${name}.`}
      </p>
    </section>
  );
}

/** The space restore points use, as a bar against their limit, with the words beside it. */
function Space({ r, drive }: { r: RestorePointFacts; drive: string }) {
  const s = spaceWords(r.space!, drive);
  return (
    <div className="rp-space">
      {s.share != null && (
        <div className={s.full ? "rp-bar is-full" : "rp-bar"} role="meter" aria-label="Space for restore points" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(s.share * 100)} aria-valuetext={`${s.used} ${s.limit}`}>
          <i style={{ width: `${Math.max(2, Math.round(s.share * 100))}%` }} />
        </div>
      )}
      <p className="rp-line"><b>{s.used}</b> <span className="faint">{s.limit}</span></p>
      {s.full && <p className="faint rp-line">The space is nearly full, so Windows deletes the oldest restore point each time it makes a new one.</p>}
    </div>
  );
}

function Point({ p, now, changes, can, word, open, onOpen }: { p: RestorePointItem; now: number; changes: Change[]; can: boolean; word: string; open: boolean; onOpen: () => void }) {
  const { openLink } = useActions();
  const source = pointSource(p);
  const when = pointWhen(p.at, now);
  const behind = source === "rig" ? changesFor(p.seq, changes) : [];
  return (
    <li className="rp-item" data-source={source}>
      <div className="rp-head">
        <span className="rp-when">{when}</span>
        <span className="rp-src">{POINT_SOURCE_LABEL[source]}</span>
        {can && <button type="button" className="btn sm rp-back" aria-expanded={open} onClick={onOpen} aria-label={`Roll back to ${when}`}>Roll back…</button>}
      </div>
      {p.name && <span className="rp-name">{p.name}</span>}
      {behind.length > 0 && (
        <span className="rp-links">
          {behind.slice(0, 3).map((c) => (
            <button key={c.id} type="button" className="f-link" onClick={() => openLink({ kind: "change", id: c.id })}>Before: {c.title}</button>
          ))}
        </span>
      )}
      {open && <Rollback p={p} when={when} after={changesAfter(p.at, changes).length} word={word} now={now} />}
    </li>
  );
}

/** What a roll back to this point does, the steps in Windows' window, and the button that opens it. */
function Rollback({ p, when, after, word, now }: { p: RestorePointItem; when: string; after: number; word: string; now: number }) {
  const { client } = useActions();
  const [opening, setOpening] = useState(false);
  const button = !!client.previewOpenSystemRestore && !!client.applyStep;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  return (
    <div className="rp-panel" role="region" aria-label={`Roll back to ${when}`} tabIndex={-1} ref={ref}>
      <ul className="rp-facts">
        {rollbackFacts(word, after).map((f) => <li key={f.what} className={factClass[f.tone]}>{f.what}</li>)}
      </ul>
      <ol className="cc-steps" aria-label="How to roll back">
        {rollbackSteps(p, now, button).map((s) => <li key={s}>{s}</li>)}
      </ol>
      {button && (opening
        ? <OpenCard onClose={() => setOpening(false)} />
        : <button type="button" className="btn primary sm" onClick={() => setOpening(true)}>Open System Restore</button>)}
    </div>
  );
}

/** Rig's card for a restore point step: it reads as it opens, then waits for the person. `title` is the changes log's. */
function PointCard({ step, title, why, read, onClose }: { step: HelperStep; title: string; why: string; read?: () => Promise<PreviewReply>; onClose: () => void }) {
  const { client, toast, refreshChanges } = useActions();
  const pc = useAppSelector((s) => ({ id: s.pc.id, name: s.pc.name }));
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const [steps, setSteps] = useState(false);
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const look = () => run("read it", async () => {
    setOutcome(null);
    setPreview(read ? await read() : await client.previewStep!(pc.id, step, false));
  });
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void look(); } });
  if (steps) {
    return (
      <div className="rp-own">
        <p className="muted">To do it yourself: open Start and search for Create a restore point. Create makes one; Configure turns System Protection on or off; System Restore rolls back.</p>
        <button className="f-link" type="button" onClick={onClose}>Close</button>
      </div>
    );
  }
  return (
    <StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
      onRead={look}
      onApply={() => run("do it", async () => {
        if (preview?.outcome !== "ready" || !client.applyStep) return;
        setOutcome({ apply: await client.applyStep(pc.id, preview.nonce, { title, by: "you", why }) });
        await refreshChanges();
        await refreshChanges();
      })}
      onUndo={() => {}}
      onDecline={onClose}
      onSteps={() => setSteps(true)} />
  );
}

/** Windows' System Restore window, opened only from the button the person pressed under the steps. */
export function OpenCard({ onClose }: { onClose: () => void }) {
  const { client } = useActions();
  const pcId = useAppSelector((s) => s.pc.id, Object.is);
  return (
    <PointCard step={{ kind: "native", op: { name: "openSystemRestore" } }} title={OPEN_RESTORE_WORDS.done} why="You chose to roll back, and opened Windows' System Restore."
      read={() => client.previewOpenSystemRestore!(pcId)} onClose={onClose} />
  );
}
