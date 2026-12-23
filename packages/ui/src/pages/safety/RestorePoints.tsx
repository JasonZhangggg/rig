// Restore points, in their sheet on the Safety tab: whether System Protection is on for the drive Windows is on, the
// space restore points use against their limit, and each one, newest first, with what made it and, for Rig's own, the
// changes it stands behind (packages/core/src/restorePoints.ts).
//
// Three things to do, each on Rig's usual card (it reads first and runs only once approved): Make one now, Turn on
// System Protection when it's off, and, under each point, Roll back: numbered steps that say what a roll back does, then
// Open System Restore, which only opens Windows' own window. Rig never rolls back by itself. The list shows wherever the
// safety facts do; the buttons only in the Rig app on the PC itself.

import { useEffect, useRef, useState } from "react";
import {
  changesAfter, changesFor, OPEN_RESTORE_WORDS, pointSource, pointWhen, POINT_SOURCE_LABEL, RESTORE_POINT_WORDS, rollbackFacts, rollbackSteps, spaceWords, waitLine,
  type Change, type RestorePointAction, type RestorePointFacts, type RestorePointItem,
} from "@rig/core";
import { useActions, useAppSelector, useData, useMachineWord } from "../../state";
import { useHere } from "../logs/Recorder";
import { useKept } from "../../nav";
import { OpenButton, OpenCard } from "../../components/InPlace";
import { SafetyStep, useOpenJob } from "./run";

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
  const [open, setOpen] = useOpenJob("restore");
  const [back, setBack] = useState<number | null>(null);
  const [all, setAll] = useKept("restore.all", false);
  // An older helper reads only how many there are; the sheet's own line already says that.
  if (!r?.points && !r?.drives) return null;
  const can = here && !!client.previewStep && !!client.applyStep;
  const on = r.drives?.find((d) => d.drive === sys)?.on;
  const points = r.points ?? [];
  const shown = all ? points : points.slice(0, FIRST);
  const wait = on ? waitLine(r) : null;
  const now = Date.now();
  return (
    <div className="rp">
      {r.space && <Space r={r} drive={sys} />}
      <div className="rp-acts">
        {on === false && (can
          ? <OpenButton id="rp-card" className="btn primary sm" open={open === "turnOn"} onToggle={() => setOpen(open === "turnOn" ? null : "turnOn")}>Turn on System Protection…</OpenButton>
          : <p className="faint rp-line">Turn it on in Start, Create a restore point, Configure.</p>)}
        {on === true && (!wait || open === "make") && can && <OpenButton id="rp-card" className="btn primary sm" open={open === "make"} onToggle={() => setOpen(open === "make" ? null : "make")}>Make one now…</OpenButton>}
        {wait && <p className="faint rp-line">{wait}</p>}
      </div>
      {(open === "make" || open === "turnOn") && can && <OpenCard id="rp-card" className="rp-card"><PointCard key={open} action={open} onClose={() => setOpen(null)} /></OpenCard>}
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
    </div>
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
    <li className="rp-item">
      <div className="rp-main">
        <b className="rp-when">{when}</b>
        <span className="rp-src">{POINT_SOURCE_LABEL[source]}</span>
        {p.name && <span className="rp-name">{p.name}</span>}
        {behind.length > 0 && (
          <span className="rp-links">
            {behind.slice(0, 3).map((c) => (
              <button key={c.id} type="button" className="f-link" onClick={() => openLink({ kind: "change", id: c.id })}>Before: {c.title}</button>
            ))}
          </span>
        )}
      </div>
      {can && (
        <OpenButton id="rp-back" className="btn sm rp-back" open={open} label={`Roll back to ${when}`} onToggle={onOpen}>Roll back…</OpenButton>
      )}
      {open && <OpenCard id="rp-back" className="rp-panel-in"><Rollback p={p} when={when} after={changesAfter(p.at, changes).length} word={word} now={now} /></OpenCard>}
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
      {button && <OpenButton id="rp-restore" className="btn primary sm" open={opening} onToggle={() => setOpening(!opening)}>Open System Restore…</OpenButton>}
      {opening && <OpenCard id="rp-restore"><SystemRestoreCard onClose={() => setOpening(false)} /></OpenCard>}
    </div>
  );
}

const YOURSELF = "To do it yourself: open Start and search for Create a restore point. Create makes one; Configure turns System Protection on or off; System Restore rolls back.";

/** Rig's card for making a restore point, or for turning them on. */
function PointCard({ action, onClose }: { action: RestorePointAction; onClose: () => void }) {
  return (
    <SafetyStep id={action} topic="restore" step={{ kind: "native", op: { name: "restorePoint", action } }} title={RESTORE_POINT_WORDS[action].done} own={YOURSELF}
      doing={action === "make" ? "Making a restore point" : "Turning on System Protection"} takes={action === "make" ? "It can take a minute or two." : undefined}
      why={action === "make" ? "You chose to make a restore point from the Safety tab." : "You chose to turn on System Protection from the Safety tab."} onClose={onClose} />
  );
}

/** Windows' System Restore window, opened only from the button the person pressed under the steps. */
export function SystemRestoreCard({ onClose }: { onClose: () => void }) {
  const { client } = useActions();
  const pcId = useAppSelector((s) => s.pc.id, Object.is);
  return (
    <SafetyStep id="systemRestore" topic="restore" step={{ kind: "native", op: { name: "openSystemRestore" } }} title={OPEN_RESTORE_WORDS.done} own={YOURSELF} doing="Opening System Restore"
      why="You chose to roll back, and opened Windows' System Restore." read={() => client.previewOpenSystemRestore!(pcId)} onClose={onClose} />
  );
}
