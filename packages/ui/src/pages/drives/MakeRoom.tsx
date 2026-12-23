// Moving things off a drive, in a sheet on Storage: for a drive that's getting full with another that has room, what could
// move there, biggest first, with its size. The person's own folders
// move with Rig's folder move (moveKnownFolder), on the same card as any change Rig makes: it reads first, runs only once
// approved, shows how far the copy has come, and can be undone. Games move with their launcher's own Move, so Rig gives
// the launcher's steps; other big folders get the steps to move them by hand. Rig never moves a game behind its launcher.

import { useEffect, useRef, useState } from "react";
import {
  bestTarget, fits, folderBlock, KEEP_FREE_GB, folderSteps, launcherSteps, locationSteps, moveOne, roomPlan, spaceText,
  type DriveMap, type HelperStep, type KnownFolderRead, type PreviewReply, type RoomItem, type RoomPlan, type RoomTarget, type StepOutcome, type StepProgress,
} from "@rig/core";
import { StepCard } from "../../components/change";
import { ReadFailed, readValue, useRead } from "../../reads";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { useHere } from "../logs/Recorder";
import { OpenButton, OpenCard } from "../../components/InPlace";
import { Loading } from "../../components/Loading";
import { Shown, useRunning } from "./StaySheet";

/** The plans for moving things: one for each drive that's getting full, else for the one with a roomier neighbour, unless that's Windows' own: filling C: up is no help. */
function plansOf(drives: DriveMap[], read: KnownFolderRead | null, busy: string | null): RoomPlan[] {
  const plans: RoomPlan[] = [];
  for (const d of drives) {
    const letter = d.volumes[0]?.match(/^([A-Z]):/i)?.[1].toUpperCase();
    const plan = roomPlan(d, drives, read, { evenWithRoom: !!letter && busy === letter });
    if (plan) plans.push(plan);
  }
  if (plans.length) return plans;
  const own = drives.find((d) => d.system)?.volumes[0]?.charAt(0).toUpperCase();
  const tight = drives.find((d) => { const m = moveOne(d, drives); return m && m.to !== `${own}:`; });
  const plan = tight && roomPlan(tight, drives, read, { evenWithRoom: true });
  return plan && plan.items.length ? [plan] : [];
}

/** Where the person's folders are, and whether Rig can move them from here. Where it can't be read, the plan has the games and apps alone. */
function useFolders() {
  const { client } = useActions();
  const canMove = useHere() && !!client.knownFolders && !!client.previewStep && !!client.applyStep && client.caps.applyChanges;
  return { canMove, folders: useRead<KnownFolderRead>("knownFolders", canMove && ((id) => client.knownFolders!(id))) };
}

/** How much of what's on a plan's drive could move, at most what the other drives have room for. */
function movableOf(plan: RoomPlan): number {
  const room = plan.targets.reduce((n, t) => n + Math.max(0, t.freeGb - KEEP_FREE_GB), 0);
  return Math.min(room, plan.items.filter((i) => !(i.kind === "folder" && folderBlock(i)) && bestTarget(plan, i.gb)).reduce((n, i) => n + i.gb, 0));
}

/** "Move things to D:", or to another drive where there's more than one to pick. */
const titleOf = (plans: RoomPlan[]) => {
  const to = new Set(plans.flatMap((p) => p.targets.map((t) => t.letter)));
  return to.size === 1 ? `Move things to ${[...to][0]}:` : "Move things to another drive";
};

/** Moving things, for its line on the page. Null on a PC with nowhere to move them. */
export function useMoveLine(): { title: string; figure: string | null; meta: string; failed?: boolean } | null {
  const drives = useAppSelector((c) => c.pc.drives, Object.is) ?? [];
  const { folders } = useFolders();
  const plans = plansOf(drives, readValue(folders), null);
  if (!plans.length) return null;
  const title = titleOf(plans);
  if (folders.state === "failed") return { title, figure: null, meta: "Rig couldn't read where your folders are", failed: true };
  const items = plans.flatMap((p) => p.items), gb = plans.reduce((n, p) => n + movableOf(p), 0);
  if (!items.length) return { title, figure: "Nothing big to move", meta: "Folders and games that could live on another drive" };
  return { title, figure: gb > 0 ? `Up to ${spaceText(gb)}` : null, meta: `${items.slice(0, 2).map((i) => i.name).join(", ")}${items.length > 2 ? ` and ${items.length - 2} more` : ""}` };
}

/**
 * The Move things sheet: for each drive that's getting full, what could move and where. A drive stays while a card for it
 * is open, even once it has room again, so the result and its Undo don't vanish under the person.
 */
export function MakeRoom() {
  const drives = useAppSelector((c) => c.pc.drives, Object.is) ?? [];
  const { canMove, folders } = useFolders();
  const [busy, setBusy] = useState<string | null>(null);
  const plans = plansOf(drives, readValue(folders), busy);
  return (
    <div className="st-body">
      <ReadFailed read={folders} what="where your folders are" />
      {plans.length === 0 && <p className="sm-detail">There's nothing to move now.</p>}
      {plans.map((plan) => (
        <RoomPanel key={plan.letter} plan={plan} canMove={canMove} reading={folders.state === "reading"} fromSsd={isSsd(drives.find((d) => d.volumes.some((v) => v.toUpperCase().startsWith(`${plan.letter}:`)))?.media)}
          onBusy={(on) => setBusy(on ? plan.letter : null)} onMoved={folders.again} />
      ))}
    </div>
  );
}

const isSsd = (m: DriveMap["media"] | undefined) => m === "nvme" || m === "ssd";
const keyOf = (i: RoomItem) => `${i.kind}:${i.kind === "folder" ? i.id : i.name}`;

type Open = { key: string; item: RoomItem; to: string };

function RoomPanel({ plan, canMove, reading, fromSsd, onBusy, onMoved }: { plan: RoomPlan; canMove: boolean; reading: boolean; fromSsd: boolean; onBusy: (on: boolean) => void; onMoved: () => void }) {
  const [open, setOpen] = useState<Open | null>(null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const items = plan.items;
  // A row whose card is open stays, even once it moved off this drive.
  const rows = open && !items.some((i) => keyOf(i) === open.key) ? [open.item, ...items] : items;
  const roomiest = plan.targets[0];
  const close = () => { setOpen(null); onBusy(false); };
  return (
    <section className="st-figs mr" aria-label={`Move things off ${plan.letter}:`}>
      <p className="st-big"><b>{spaceText(plan.freeGb)}</b> free on {plan.letter}:, <b>{spaceText(roomiest.freeGb)}</b> on {roomiest.letter}:{plan.targets.length > 1 && ` and ${plan.targets.length - 1} more`}</p>
      {reading && <Loading className="fs-tip">Reading where your folders are…</Loading>}
      {rows.length === 0 ? (
        <p className="sm-detail">Nothing big on {plan.letter}: can move. Clear leftovers shows what's safe to clear.</p>
      ) : (
        <ul className="mr-rows" aria-label={`What can move off ${plan.letter}:`}>
          {rows.map((item) => {
            const key = keyOf(item);
            const target = plan.targets.find((t) => t.letter === picked[key]) ?? bestTarget(plan, item.gb);
            return (
              <Item key={key} item={item} plan={plan} target={target} canMove={canMove} fromSsd={fromSsd} here={items.includes(item)}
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

const launcherName: Record<string, string> = { steam: "Steam", epic: "Epic Games", xbox: "Xbox app", gog: "GOG Galaxy" };

/** The grey line under a row's name: where it is or which launcher keeps it. */
function metaOf(item: RoomItem, letter: string): string {
  if (item.kind === "folder") return item.path ? `${item.partial ? "At least this much. " : ""}${item.path}` : "Your folder";
  if (item.kind === "game") return item.launcher ? `Game in ${launcherName[item.launcher]}` : "Game";
  return `Folder on ${letter}:`;
}

type ItemProps = {
  item: RoomItem; plan: RoomPlan; target: RoomTarget | null; canMove: boolean; fromSsd: boolean; open: Open | null;
  /** It's still on this drive: once it moved, its row stays for the result, without the before and after. */
  here: boolean;
  onPick: (letter: string) => void; onOpen: (to: string) => void; onClose: () => void; onMoved: () => void;
};

function Item({ item, plan, target, canMove, fromSsd, open, here, onPick, onOpen, onClose, onMoved }: ItemProps) {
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
          <span className="mr-meta">{!target && !blocked ? `Too big for ${plan.targets.length === 1 ? `${plan.targets[0].letter}:` : "your other drives"}` : metaOf(item, plan.letter)}</span>
        </span>
        <span className="num mr-gb">{spaceText(item.gb)}</span>
        <span className="mr-act">
          {(target || blocked || open) && <OpenButton id="mr-card" open={!!open} onToggle={() => (open ? onClose() : onOpen(target?.letter ?? ""))} label={rigMoves ? `Move ${item.name}…` : `How to move ${item.name}`}>{label}</OpenButton>}
        </span>
        {!blocked && target && choices.length > 1 && !open && (
          <label className="mr-pick">
            <span className="sr-only">Move {item.name} to</span>
            <span aria-hidden="true">to</span>
            <select value={target.letter} onChange={(e) => onPick(e.target.value)}>
              {choices.map((t) => <option key={t.letter} value={t.letter}>{t.letter}: ({spaceText(t.freeGb)} free)</option>)}
            </select>
          </label>
        )}
      </div>
      {open && (
        <OpenCard id="mr-card" className="mr-open dc-card">
          {target && !blocked && here && <Shift plan={plan} target={plan.targets.find((t) => t.letter === open.to) ?? target} gb={item.gb} />}
          {blocked ? <Steps title={`Move ${item.name} in OneDrive`} lead={blocked.why} />
            : rigMoves ? <FolderCard item={item as Extract<RoomItem, { kind: "folder" }>} to={open.to} onClose={onClose} onMoved={onMoved} />
            : <OwnSteps item={item} to={`${open.to}:`} slower={fromSsd && plan.targets.find((t) => t.letter === open.to)?.media === "hdd"} />}
        </OpenCard>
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
function Steps({ title, lead, steps, tip }: { title: string; lead?: string; steps?: string[]; tip?: string }) {
  return (
    <div className="mr-steps">
      <p className="mr-steps-head">{title}</p>
      {lead && <p className="muted">{lead}</p>}
      {steps && <ol className="fs-steps" aria-label={title}>{steps.map((s) => <li key={s}>{s}</li>)}</ol>}
      {tip && <p className="faint">{tip}</p>}
    </div>
  );
}

/** The launcher's own Move for a game, Windows' Location tab for a folder Rig can't move from here, or cut and paste. */
function OwnSteps({ item, to, slower }: { item: RoomItem; to: string; /** From an SSD to a hard drive. */ slower: boolean }) {
  if (item.kind === "game") {
    const how = launcherSteps(item.launcher, item.name, to);
    return <Steps title={`Move ${item.name} with ${how.name}`} lead={`Rig doesn't move games itself: the launcher has to know where the game is, or it won't start.${slower ? ` It most likely loads slower from ${to}, a hard drive.` : ""}`} steps={how.steps} tip={how.tip} />;
  }
  if (item.kind === "folder") return <Steps title={`Move ${item.name} with Windows`} steps={locationSteps(item.name, to)} tip="Rig can move it for you in the Rig app on this PC." />;
  return <Steps title={`Move ${item.name} yourself`} steps={folderSteps(item.name, to)} />;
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
  const running = useRunning();
  const read = () => run("read the folder", async () => {
    if (!client.previewStep) return;
    setOutcome(null);
    setPreview(await client.previewStep(pc.id, step, false));
  });
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void read(); } });
  if (steps) return <Steps title={`Move ${item.name} with Windows`} steps={locationSteps(item.name, `${to}:`)} />;
  return (
    <>
      {copying && <Copying name={item.name} what={copying.what} p={copying.p} to={copying.what === "move" ? `${to}:` : null} />}
      <Shown at={outcome ?? preview}><StepCard step={step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
        onRead={read}
        onApply={() => run("start the move", async () => {
          if (preview?.outcome !== "ready" || !client.applyStep) return;
          const apply = await running(() => watched("move", () => client.applyStep!(pc.id, preview.nonce, { title: `Moved ${item.name} to ${to}:`, by: "you", why: "You chose to move it from Storage's Move things." })));
          setOutcome({ apply });
          await refreshChanges();
          onMoved();
        })}
        onUndo={(force) => run("move it back", async () => {
          if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
          const undo = await running(() => watched("back", () => client.undoStep!(pc.id, outcome.apply.outcome === "applied" ? outcome.apply.undo.id : "", force)));
          setOutcome({ ...outcome, undo });
          await refreshChanges();
          onMoved();
        })}
        onDecline={onClose}
        onSteps={() => setSteps(true)} /></Shown>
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
