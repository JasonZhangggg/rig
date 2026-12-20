// Make room on C:, on the storage map: for a nearly full drive with another drive that has room, what could move there,
// biggest first, each with its size as a bar, the drive it would go to and what that frees. The person's own folders
// move with Rig's folder move (moveKnownFolder), on the same card as any change Rig makes: it reads first, runs only once
// approved, shows how far the copy has come, and can be undone. Games move with their launcher's own Move, so Rig gives
// the launcher's steps; other big folders get the steps to move them by hand. Rig never moves a game behind its launcher.

import { useEffect, useRef, useState } from "react";
import {
  bestTarget, fits, folderBlock, KEEP_FREE_GB, folderSteps, launcherSteps, locationSteps, roomHeadline, roomPlan, spaceText,
  type HelperStep, type KnownFolderRead, type PreviewReply, type RoomItem, type RoomPlan, type RoomTarget, type StepOutcome, type StepProgress,
} from "@rig/core";
import { StepCard } from "../../components/change";
import { numbered } from "../../components/Lede";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { useHere } from "../logs/Recorder";

export const MAKE_ROOM_ID = "make-room";

type FolderLoad = { state: "reading" } | { state: "read"; read: KnownFolderRead } | { state: "none" };

/** Where the person's folders are, read once when the panel shows and again after a move. Null where it can't be read. */
function useFolders(on: boolean): { load: FolderLoad; again: () => void } {
  const { client } = useActions();
  const pcId = useAppSelector((c) => c.pc.id, Object.is);
  const [load, setLoad] = useState<FolderLoad>({ state: on && client.knownFolders ? "reading" : "none" });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!on || !client.knownFolders) return;
    let live = true;
    client.knownFolders(pcId)
      .then((read) => live && setLoad({ state: "read", read }))
      .catch(() => live && setLoad({ state: "none" }));
    return () => { live = false; };
  }, [on, client, pcId, tries]);
  return { load, again: () => setTries((n) => n + 1) };
}

/**
 * One panel for each nearly full drive that has somewhere to move things. It stays while a card in it is open, even
 * once the drive has room again, so the result and its Undo don't vanish under the person.
 */
export function MakeRoom() {
  const drives = useAppSelector((c) => c.pc.drives, Object.is);
  const { client } = useActions();
  const here = useHere();
  const canMove = here && !!client.knownFolders && !!client.previewStep && !!client.applyStep && client.caps.applyChanges;
  const folders = useFolders(canMove);
  const [busy, setBusy] = useState<string | null>(null);
  if (!drives?.length) return null;
  const read = folders.load.state === "read" ? folders.load.read : null;
  const plans: RoomPlan[] = [];
  for (const d of drives) {
    const letter = d.volumes[0]?.match(/^([A-Z]):/i)?.[1].toUpperCase();
    const plan = roomPlan(d, drives, read, { evenWithRoom: !!letter && busy === letter });
    if (plan) plans.push(plan);
  }
  if (!plans.length) return null;
  return (
    <>
      {plans.map((plan) => (
        <RoomPanel key={plan.letter} plan={plan} canMove={canMove} reading={folders.load.state === "reading"}
          onBusy={(on) => setBusy(on ? plan.letter : null)} onMoved={folders.again} />
      ))}
    </>
  );
}

const keyOf = (i: RoomItem) => `${i.kind}:${i.kind === "folder" ? i.id : i.name}`;

type Open = { key: string; item: RoomItem; to: string };

function RoomPanel({ plan, canMove, reading, onBusy, onMoved }: { plan: RoomPlan; canMove: boolean; reading: boolean; onBusy: (on: boolean) => void; onMoved: () => void }) {
  const [open, setOpen] = useState<Open | null>(null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const items = plan.items;
  // A row whose card is open stays, even once it moved off this drive.
  const rows = open && !items.some((i) => keyOf(i) === open.key) ? [open.item, ...items] : items;
  const most = Math.max(1, ...rows.map((i) => i.gb));
  // What could move, at most what the other drives have room for.
  const room = plan.targets.reduce((n, t) => n + Math.max(0, t.freeGb - KEEP_FREE_GB), 0);
  const movable = Math.min(room, items.filter((i) => !(i.kind === "folder" && folderBlock(i)) && bestTarget(plan, i.gb)).reduce((n, i) => n + i.gb, 0));
  const roomiest = plan.targets[0];
  const close = () => { setOpen(null); onBusy(false); };
  return (
    <section className="card fs mr" id={MAKE_ROOM_ID} aria-labelledby={`mr-h-${plan.letter}`}>
      <div className="fs-top">
        <div className="fs-head">
          <h2 id={`mr-h-${plan.letter}`} className="fs-label">Make room on {plan.letter}:</h2>
          <p className="fs-big">{numbered(roomHeadline(plan), { tone: "look" })}</p>
        </div>
        {movable > 0 && (
          <p className="mr-can">
            <span className="mr-can-n num">{spaceText(movable)}</span>
            <span className="faint">can move to {plan.targets.length === 1 ? `${roomiest.letter}:, which has ${spaceText(roomiest.freeGb)} free` : "your other drives"}</span>
          </p>
        )}
      </div>
      <FullBar plan={plan} movable={movable} />
      {reading && <p className="faint fs-tip" aria-live="polite">Reading where your folders are…</p>}
      {rows.length === 0 ? (
        <p className="muted fs-tip">Nothing big on {plan.letter}: can move. Free up space below shows what's safe to clear.</p>
      ) : (
        <ul className="mr-rows" aria-label={`What can move off ${plan.letter}:`}>
          {rows.map((item) => {
            const key = keyOf(item);
            const target = plan.targets.find((t) => t.letter === picked[key]) ?? bestTarget(plan, item.gb);
            return (
              <Item key={key} item={item} plan={plan} most={most} target={target} canMove={canMove} here={items.includes(item)}
                open={open?.key === key ? open : null}
                onPick={(letter) => setPicked((p) => ({ ...p, [key]: letter }))}
                onOpen={(to) => { setOpen({ key, item, to }); onBusy(true); }}
                onClose={close} onMoved={onMoved} />
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The full drive's bar: what stays, what could move (striped) and what's free. */
function FullBar({ plan, movable }: { plan: RoomPlan; movable: number }) {
  const stay = Math.max(0, plan.usedGb - movable);
  return (
    <div className="mr-full" role="img" aria-label={`${plan.letter}: ${spaceText(plan.usedGb)} used, ${spaceText(movable)} of it could move, ${spaceText(plan.freeGb)} free`}>
      <div className="mr-meter is-tall">
        <i className="mr-stay" style={{ flexGrow: stay }} />
        {movable > 0 && <i className="mr-leaving" style={{ flexGrow: movable }} />}
        <i className="mr-free" style={{ flexGrow: plan.freeGb }} />
      </div>
      <p className="mr-key" aria-hidden="true">
        <span><i className="mr-stay" />Stays</span>
        {movable > 0 && <span><i className="mr-leaving" />Could move</span>}
        <span><i className="mr-free" />Free</span>
      </p>
    </div>
  );
}

const launcherName: Record<string, string> = { steam: "Steam", epic: "Epic Games", xbox: "Xbox app", gog: "GOG Galaxy" };

/** The grey line under a row's name: where it is or which launcher keeps it. */
function metaOf(item: RoomItem, letter: string): string {
  if (item.kind === "folder") return item.path ? `${item.partial ? "At least this much. " : ""}${item.path}` : "Your folder";
  if (item.kind === "game") return item.launcher ? `Game in ${launcherName[item.launcher]}` : "Game";
  return `Folder on ${letter}:`;
}

type ItemProps = {
  item: RoomItem; plan: RoomPlan; most: number; target: RoomTarget | null; canMove: boolean; open: Open | null;
  /** It's still on this drive: once it moved, its row stays for the result, without the before and after. */
  here: boolean;
  onPick: (letter: string) => void; onOpen: (to: string) => void; onClose: () => void; onMoved: () => void;
};

function Item({ item, plan, most, target, canMove, open, here, onPick, onOpen, onClose, onMoved }: ItemProps) {
  const blocked = item.kind === "folder" ? folderBlock(item) : null;
  const choices = plan.targets.filter((t) => fits(t, item.gb));
  const rigMoves = item.kind === "folder" && canMove && !blocked;
  const label = rigMoves ? "Move…" : "How to move";
  return (
    <li className={`mr-row${open ? " is-open" : ""}`}>
      <div className="mr-line">
        <span className="mr-name">
          <b>{item.name}</b>
          {blocked && <span className="chip warn mr-chip">{blocked.chip}</span>}
          <span className="mr-meta">{metaOf(item, plan.letter)}</span>
        </span>
        <span className="mr-size" aria-label={`${spaceText(item.gb)}`}>
          <span className="mr-meter" aria-hidden="true"><i className="mr-leaving" style={{ width: `${Math.max(2, (item.gb / most) * 100)}%` }} /></span>
          <span className="num mr-gb">{spaceText(item.gb)}</span>
        </span>
        <span className="mr-to">
          {blocked ? null : !target ? <span className="faint">Too big to move</span> : choices.length > 1 && !open ? (
            <label className="mr-pick">
              <span className="sr-only">Move {item.name} to</span>
              <span aria-hidden="true">to</span>
              <select value={target.letter} onChange={(e) => onPick(e.target.value)}>
                {choices.map((t) => <option key={t.letter} value={t.letter}>{t.letter}: ({spaceText(t.freeGb)} free)</option>)}
              </select>
            </label>
          ) : <span className="mr-arrow">to <b>{target.letter}:</b></span>}
        </span>
        <span className="mr-act">
          {(target || blocked) && !open && <button type="button" className={`btn sm${rigMoves ? " primary" : ""}`} onClick={() => onOpen(target?.letter ?? "")}>{blocked ? "How to move" : label}</button>}
        </span>
      </div>
      {open && (
        <div className="mr-open">
          {target && !blocked && here && <Shift plan={plan} target={plan.targets.find((t) => t.letter === open.to) ?? target} gb={item.gb} />}
          {blocked ? <Steps title={`Move ${item.name} in OneDrive`} lead={blocked.why} onClose={onClose} />
            : rigMoves ? <FolderCard item={item as Extract<RoomItem, { kind: "folder" }>} to={open.to} onClose={onClose} onMoved={onMoved} />
            : <OwnSteps item={item} to={`${open.to}:`} onClose={onClose} />}
        </div>
      )}
    </li>
  );
}

/** Both drives before and after: what leaves the full one, and what lands on the other. */
function Shift({ plan, target, gb }: { plan: RoomPlan; target: RoomTarget; gb: number }) {
  return (
    <div className="mr-shift" role="group" aria-label="Before and after">
      <DriveShift label={`${plan.letter}:`} sizeGb={plan.sizeGb} freeGb={plan.freeGb} gb={gb} dir="out" />
      <DriveShift label={`${target.letter}:`} sizeGb={target.sizeGb} freeGb={target.freeGb} gb={gb} dir="in" />
    </div>
  );
}

function DriveShift({ label, sizeGb, freeGb, gb, dir }: { label: string; sizeGb: number; freeGb: number; gb: number; dir: "out" | "in" }) {
  const used = Math.max(0, sizeGb - freeGb);
  const after = Math.max(0, dir === "out" ? freeGb + gb : freeGb - gb);
  const stay = dir === "out" ? Math.max(0, used - gb) : used;
  return (
    <div className="mr-drive">
      <p className="mr-drive-head">
        <b>{label}</b>
        <span className="num faint">{spaceText(freeGb)} free</span>
        <span aria-hidden="true" className="faint">→</span>
        <span className="sr-only">then</span>
        <b className={`num${dir === "out" ? " mr-gain" : ""}`}>{spaceText(after)} free</b>
      </p>
      <div className="mr-meter" aria-hidden="true">
        <i className="mr-stay" style={{ flexGrow: stay }} />
        <i className={dir === "out" ? "mr-leaving" : "mr-arriving"} style={{ flexGrow: gb }} />
        <i className="mr-free" style={{ flexGrow: Math.max(0, sizeGb - stay - gb) }} />
      </div>
    </div>
  );
}

/** Steps the person follows themselves, numbered, with a line above and a tip under when there is one. */
function Steps({ title, lead, steps, tip, onClose }: { title: string; lead?: string; steps?: string[]; tip?: string; onClose: () => void }) {
  return (
    <div className="mr-steps">
      <p className="mr-steps-head">{title}</p>
      {lead && <p className="muted">{lead}</p>}
      {steps && <ol className="fs-steps" aria-label={title}>{steps.map((s) => <li key={s}>{s}</li>)}</ol>}
      {tip && <p className="faint">{tip}</p>}
      <button className="f-link" type="button" onClick={onClose}>Close</button>
    </div>
  );
}

/** The launcher's own Move for a game, Windows' Location tab for a folder Rig can't move from here, or cut and paste. */
function OwnSteps({ item, to, onClose }: { item: RoomItem; to: string; onClose: () => void }) {
  if (item.kind === "game") {
    const how = launcherSteps(item.launcher, item.name, to);
    return <Steps title={`Move ${item.name} with ${how.name}`} lead={`Rig doesn't move games itself: the launcher has to know where the game is, or it won't start.`} steps={how.steps} tip={how.tip} onClose={onClose} />;
  }
  if (item.kind === "folder") return <Steps title={`Move ${item.name} with Windows`} steps={locationSteps(item.name, to)} tip="Rig can move it for you in the Rig app on this PC." onClose={onClose} />;
  return <Steps title={`Move ${item.name} yourself`} steps={folderSteps(item.name, to)} onClose={onClose} />;
}

/** The folder move's card: it reads as it opens, shows how far the copy has come while it runs, then the result and Undo. */
function FolderCard({ item, to, onClose, onMoved }: { item: Extract<RoomItem, { kind: "folder" }>; to: string; onClose: () => void; onMoved: () => void }) {
  const { client, toast, refreshChanges } = useActions();
  const pc = useAppSelector((s) => ({ id: s.pc.id, name: s.pc.name }));
  const word = useMachineWord();
  const step: HelperStep = { kind: "native", op: { name: "moveKnownFolder", folder: item.id, to } };
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const [steps, setSteps] = useState(false);
  const [copying, setCopying] = useState<{ what: "move" | "back"; p: StepProgress | null } | null>(null);
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing moved. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  /** Runs a long step while asking how far its copy has come, every half second. */
  const watched = async <T,>(what: "move" | "back", f: () => Promise<T>): Promise<T> => {
    setCopying({ what, p: null });
    let live = true;
    const tick = async () => {
      while (live) {
        const p = await client.stepProgress?.(pc.id).catch(() => null) ?? null;
        if (live && p) setCopying({ what, p });
        await new Promise((r) => setTimeout(r, 500));
      }
    };
    void tick();
    try { return await f(); } finally { live = false; setCopying(null); }
  };
  const read = () => run("read the folder", async () => {
    if (!client.previewStep) return;
    setOutcome(null);
    setPreview(await client.previewStep(pc.id, step, false));
  });
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void read(); } });
  if (steps) return <Steps title={`Move ${item.name} with Windows`} steps={locationSteps(item.name, `${to}:`)} onClose={onClose} />;
  return (
    <>
      {copying && <Copying name={item.name} what={copying.what} p={copying.p} to={copying.what === "move" ? `${to}:` : null} />}
      <StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
        onRead={read}
        onApply={() => run("start the move", async () => {
          if (preview?.outcome !== "ready" || !client.applyStep) return;
          const apply = await watched("move", () => client.applyStep!(pc.id, preview.nonce, { title: `Moved ${item.name} to ${to}:`, by: "you", why: "You chose to move it from the storage map's Make room panel." }));
          setOutcome({ apply });
          await refreshChanges();
          onMoved();
        })}
        onUndo={(force) => run("move it back", async () => {
          if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
          const undo = await watched("back", () => client.undoStep!(pc.id, outcome.apply.outcome === "applied" ? outcome.apply.undo.id : "", force));
          setOutcome({ ...outcome, undo });
          await refreshChanges();
          onMoved();
        })}
        onDecline={onClose}
        onSteps={() => setSteps(true)} />
    </>
  );
}

/** How far the copy has come, as a bar and the bytes in words; a bar that waits until the first numbers come in. */
function Copying({ name, what, p, to }: { name: string; what: "move" | "back"; p: StepProgress | null; to: string | null }) {
  const word = useMachineWord();
  const pct = p ? Math.round((p.done / p.total) * 100) : null;
  const gb = (b: number) => spaceText(b / 1024 ** 3);
  const words = what === "move" ? `Copying ${name}${to ? ` to ${to}` : ""}` : `Moving ${name} back`;
  return (
    <div className="mr-copy" role="status">
      <p className="mr-copy-head"><b>{words}</b>{p ? <span className="num">{gb(p.done)} of {gb(p.total)}</span> : <span className="faint">Starting…</span>}</p>
      <div className="mr-meter" role="progressbar" aria-label={words} aria-valuemin={0} aria-valuemax={100} {...(pct != null ? { "aria-valuenow": pct } : {})}>
        <i className={`mr-arriving${pct == null ? " is-waiting" : ""}`} style={{ width: `${pct ?? 100}%` }} />
      </div>
      <p className="faint mr-copy-note">Keep the {word} on until it's done. Your files stay where they are until every copy is checked.</p>
    </div>
  );
}
