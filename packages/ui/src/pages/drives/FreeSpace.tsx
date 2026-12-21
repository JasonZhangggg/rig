import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CLEANUP_WORDS, cleanTiles, clearSteps, clearWords, freeSpaceWords, freeUpSpace, helperStep, redWhy, spaceText, TILE_ROWS, type CleanTile, type Cleanup, type CleanupRead, type DriveMap, type HelperStep, type PreviewReply, type StepOutcome, type StorageSenseOffer } from "@rig/core";
import { useHere } from "../logs/Recorder";
import { ClearCard } from "./ClearCard";
import { ListSection, Row, RowFigure, Rows } from "../../components/Rows";
import { numbered } from "../../components/Lede";
import { StepCard } from "../../components/change";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { FREE_SPACE_ID } from "../shared";

type Load = { state: "reading" } | { state: "read"; read: CleanupRead } | { state: "failed"; why: string };

/** Where most of the safe ones are cleared, so the person can tick them together. */
/** How many safe rows show before "Show all". */
const TOP = 3;

const TOGETHER = "Most of these are in Settings > System > Storage > Temporary files, so you can tick them all at once.";

/**
 * What on the PC is safe to clear, how much each frees, and how. Rig reads the sizes but clears none of these itself:
 * each row's Details has the steps in Windows' own tools. The one change it makes is turning on Storage Sense, through
 * its own card: read first, applied only once the person approves, and undone from there or from Changes.
 */
export function FreeSpace() {
  const { client, ask, toast, refreshChanges } = useActions();
  const pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name }));
  const drives = useAppSelector((c) => c.pc.drives, Object.is);
  const [load, setLoad] = useState<Load>({ state: "reading" });
  const [tries, setTries] = useState(0);
  const [lookOpen, setLookOpen] = useState(false);
  const [sense, setSense] = useState(false);
  const lookId = useId();
  const here = useHere();
  const canClear = here && !!client.previewStep && !!client.applyStep && client.caps.applyChanges;
  // After a card ran: the sizes again, without the reading state, so the open cards stay where they are.
  const quietRead = () => {
    if (!client.cleanupSizes) return;
    client.cleanupSizes(pc.id).then((read) => setLoad({ state: "read", read })).catch(() => {});
  };

  useEffect(() => {
    if (!client.cleanupSizes) return;
    let live = true;
    setLoad({ state: "reading" });
    client.cleanupSizes(pc.id)
      .then((read) => live && setLoad({ state: "read", read }))
      .catch((e: unknown) => live && setLoad({ state: "failed", why: e instanceof Error ? e.message : "" }));
    return () => { live = false; };
  }, [client, pc.id, tries]);

  // "Free up space" names the card in every state. It's the heading until there's a total to say; then the total is.
  const head = <h2 id="fs-h" className="fs-label">Free up space</h2>;
  if (!client.cleanupSizes) {
    return (
      <FsCard>
        <div className="fs-top"><div className="fs-head">{head}</div></div>
        <p className="fs-note">
          <span className="faint">Rig sees what's safe to clear only in the Rig app on {pc.name}.</span>
          <button className="f-link" type="button" onClick={() => ask(`What can I safely remove to free up space on ${pc.name}?`, { fresh: true })}>Ask Rig</button>
        </p>
      </FsCard>
    );
  }
  if (load.state !== "read") {
    return (
      <FsCard busy={load.state === "reading"}>
        <div className="fs-top"><div className="fs-head">{head}</div></div>
        {load.state === "reading"
          ? <p className="faint fs-note" aria-live="polite">Checking what's safe to clear…</p>
          : (
            <p className="fs-note">
              <span className="faint">{`Rig couldn't read what's safe to clear. ${load.why}`.trim()}</span>
              <button className="f-link" type="button" onClick={() => setTries((n) => n + 1)}>Try again</button>
            </p>
          )}
      </FsCard>
    );
  }

  const plan = freeUpSpace(load.read, drives ?? [], Date.now());
  if (canClear) return <FsCard extra=" cl"><ClearSpace read={load.read} plan={plan} drives={drives ?? []} again={() => setTries((n) => n + 1)} quiet={quietRead} /></FsCard>;
  const words = freeSpaceWords(plan);
  const safe = plan.items.filter((i) => i.safety === "safe");
  const look = plan.items.filter((i) => i.safety === "look");
  return (
    <FsCard>
      <div className="fs-top">
        <div className="fs-head"><p id="fs-h" className="fs-label">Free up space</p><h2 className="fs-big">{numbered(words.headline)}</h2></div>
        {plan.storageSense && !sense && <button className="btn primary" type="button" onClick={() => setSense(true)}>Turn on Storage Sense…</button>}
      </div>
      {plan.storageSense && sense && <StorageSense offer={plan.storageSense} pc={pc} onChanged={refreshChanges} toast={toast} onClose={() => setSense(false)} />}
      {safe.length > 0 && (
        <ListSection label="Safe to clear" first={TOP} className="fs-safe"
          after={(all) => all && safe.filter((c) => c.how.steps[0]?.includes("Temporary files")).length > 1 && <p className="faint fs-tip">{TOGETHER}</p>}>
          {safe.map((c) => <CleanupRow key={c.id} c={c} />)}
        </ListSection>
      )}
      {look.length > 0 && <LookFirst look={look} gb={plan.lookGb} open={lookOpen} onToggle={() => setLookOpen(!lookOpen)} id={lookId} />}
    </FsCard>
  );
}

/** The section itself, the same element whatever state it's in, so what's on it stays put as it reads and reads again. */
function FsCard({ busy, extra = "", children }: { busy?: boolean; extra?: string; children: ReactNode }) {
  return <section className={`card fs${extra}`} id={FREE_SPACE_ID} aria-labelledby="fs-h" aria-busy={busy || undefined}>{children}</section>;
}

/** Games not played in months and old downloads: folded, as one line with their total. */
function LookFirst({ look, gb, open, onToggle, id }: { look: Cleanup[]; gb: number; open: boolean; onToggle: () => void; id: string }) {
  return (
    <div className="fs-look">
      <button className="f-link fs-look-btn" type="button" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        {`${look.length} bigger ${look.length === 1 ? "thing" : "things"} to check yourself, ${spaceText(gb)}`}
      </button>
      <div id={id} hidden={!open}>
        <p className="faint fs-tip">Games you haven't played in months and old downloads. Look before you remove them. Biggest on this drive, below, sends files you pick to the Recycle Bin.</p>
        <Rows label="Look first">{look.map((c) => <CleanupRow key={c.id} c={c} />)}</Rows>
      </div>
    </div>
  );
}

/** Steps for doing a tile yourself in Windows, from the plan's own row for it. */
function ownSteps(plan: ReturnType<typeof freeUpSpace>, id: string): string[] {
  return plan.items.find((i) => i.id === id)?.how.steps ?? ["Open Settings, then go to System > Storage > Temporary files.", "Tick what you want to clear, then choose Remove files."];
}

type Opened = { amber: HelperStep | null; red: { id: CleanTile["id"]; step: HelperStep }[]; titles: Record<string, string> };

/**
 * On this PC with the Rig app: the places Rig clears itself as tiles to tick, the drive's free space now and once
 * they're cleared, and one press that opens Rig's cards: Windows' caches on one amber card, the previous Windows and the
 * Recycle Bin each on a red card of their own. What's left is steps, and the bigger things to look at first.
 */
function ClearSpace({ read, plan, drives, again, quiet }: { read: CleanupRead; plan: ReturnType<typeof freeUpSpace>; drives: DriveMap[]; again: () => void; quiet: () => void }) {
  const { refreshChanges, toast } = useActions();
  const pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name }));
  const sys = drives.find((d) => d.system);
  const letter = sys?.volumes[0]?.match(/^[A-Z]:/i)?.[0].toUpperCase() ?? "C:";
  const tiles = cleanTiles(read.sizes, letter);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(tiles.filter((t) => t.ticked).map((t) => t.id)));
  const [opened, setOpened] = useState<Opened | null>(null);
  const [sense, setSense] = useState(false);
  const [lookOpen, setLookOpen] = useState(false);
  const lookId = useId();
  const system = sys?.freeGb != null ? { letter, freeGb: sys.freeGb } : null;
  const on = new Set([...ticked].filter((id) => tiles.some((t) => t.id === id)));
  const w = clearWords(tiles, on, system);
  const most = Math.max(1, ...tiles.map((t) => t.gb ?? 0));
  const yourself = plan.items.filter((i) => i.safety === "safe" && !TILE_ROWS.has(i.id));
  const look = plan.items.filter((i) => i.safety === "look");
  const flip = (id: string) => setTicked((t) => { const n = new Set(t); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const open = () => {
    const steps = clearSteps(tiles, on);
    setOpened({ ...steps, titles: Object.fromEntries(tiles.map((t) => [t.id, t.title])) });
  };
  const count = on.size;
  return (
    <>
      <div className="fs-top">
        <div className="fs-head">
          <p id="fs-h" className="fs-label">Free up space</p>
          <h2 className="fs-big">{numbered(w.headline)}</h2>
          {w.detail && !(sys && w.afterGb != null) && <p className="faint cl-detail">{w.detail}</p>}
        </div>
        {plan.storageSense && !sense && <button className="btn" type="button" onClick={() => setSense(true)}>Turn on Storage Sense…</button>}
      </div>
      {plan.storageSense && sense && <StorageSense offer={plan.storageSense} pc={pc} onChanged={refreshChanges} toast={toast} onClose={() => setSense(false)} />}
      {sys && system && w.afterGb != null && <FreeMeter letter={letter} sizeGb={sys.sizeGb} freeGb={system.freeGb} afterGb={w.afterGb} />}
      {tiles.length > 0 && (
        <ul className="cl-tiles" aria-label="What Rig can clear">
          {tiles.map((t) => <Tile key={t.id} t={t} on={on.has(t.id)} most={most} locked={!!opened} onFlip={() => flip(t.id)} />)}
        </ul>
      )}
      {!opened && tiles.length > 0 && (
        <div className="cl-go">
          <button className="btn primary" type="button" disabled={count === 0} onClick={open}>
            {count === 0 ? "Clear…" : `Clear ${count} ${count === 1 ? "place" : "places"}${w.tickedGb >= 0.1 ? `, ${spaceText(w.tickedGb)}` : ""}…`}
          </button>
          <span className="faint">Windows' own cleanup does it. Nothing runs until you approve it on Rig's card.</span>
        </div>
      )}
      {opened && (
        <div className="cl-cards">
          {opened.amber && (
            <ClearCard step={opened.amber} why="You chose to clear these from the storage map's Free up space."
              steps={["Open Settings, then go to System > Storage > Temporary files.", "Tick the ones you want, then choose Remove files."]}
              onDone={quiet} onClose={() => setOpened((o) => (o ? { ...o, amber: null } : o))} />
          )}
          {opened.red.map((r) => (
            <div key={r.id} className="cl-own">
              <p className="cl-own-head"><span className="chip bad">On its own card</span> {opened.titles[r.id]} can't come back, so Rig asks about it by itself.</p>
              <ClearCard step={r.step} why="You chose to clear this from the storage map's Free up space." steps={ownSteps(plan, r.id)}
                onDone={quiet} onClose={() => setOpened((o) => (o ? { ...o, red: o.red.filter((x) => x.id !== r.id) } : o))} />
            </div>
          ))}
          <button className="f-link cl-done" type="button" onClick={() => { setOpened(null); again(); }}>Done</button>
        </div>
      )}
      {yourself.length > 0 && (
        <>
          <p className="fs-label cl-sub">Clear yourself: Windows is still using these</p>
          <ListSection label="Clear yourself" first={TOP} className="fs-safe">
            {yourself.map((c) => <CleanupRow key={c.id} c={c} />)}
          </ListSection>
        </>
      )}
      {look.length > 0 && <LookFirst look={look} gb={plan.lookGb} open={lookOpen} onToggle={() => setLookOpen(!lookOpen)} id={lookId} />}
    </>
  );
}

/** Windows' drive now and once the ticked places are cleared: what stays, what clearing frees (green), and free. */
function FreeMeter({ letter, sizeGb, freeGb, afterGb }: { letter: string; sizeGb: number; freeGb: number; afterGb: number }) {
  const gain = Math.max(0, afterGb - freeGb);
  const used = Math.max(0, sizeGb - freeGb);
  return (
    <div className="cl-meter" role="img" aria-label={`${letter} ${spaceText(freeGb)} free now, ${spaceText(afterGb)} free once the ticked places are cleared`}>
      <p className="mr-drive-head">
        <b>{letter}</b>
        {gain >= 0.1 ? (
          <>
            <span className="num faint">{spaceText(freeGb)} free</span>
            <span aria-hidden="true" className="faint">→</span>
            <b className="num mr-gain">{spaceText(afterGb)} free</b>
            <span className="faint">once the ticked places are cleared</span>
          </>
        ) : <span className="num">{spaceText(freeGb)} free</span>}
      </p>
      <div className="mr-meter is-tall" aria-hidden="true">
        <i className="mr-stay" style={{ flexGrow: Math.max(0, used - gain) }} />
        {gain > 0 && <i className="cl-freed" style={{ flexGrow: gain }} />}
        <i className="mr-free" style={{ flexGrow: freeGb }} />
      </div>
    </div>
  );
}

/** One place to clear: a tick, its size as a bar against the biggest, what it is, and whether it can come back. */
function Tile({ t, on, most, locked, onFlip }: { t: CleanTile; on: boolean; most: number; locked: boolean; onFlip: () => void }) {
  const size = t.gb == null ? CLEANUP_WORDS.windowsDecides : `${t.partial ? "At least " : ""}${spaceText(t.gb)}`;
  const why = redWhy(t);
  return (
    <li className={`cl-tile${t.red ? " is-red" : ""}${on ? " is-on" : ""}`}>
      <label>
        <input type="checkbox" checked={on} disabled={locked} onChange={onFlip} aria-label={`${t.title}, ${size}`} />
        <span className="cl-tile-main">
          <span className="cl-tile-top"><b>{t.title}</b><span className={`num cl-tile-gb${t.gb == null ? " faint" : ""}`}>{size}</span></span>
          <span className="cl-bar" aria-hidden="true">{t.gb != null && <i style={{ width: `${Math.max(3, (t.gb / most) * 100)}%` }} />}</span>
          <span className="cl-tile-what">{t.what}{t.where && t.where !== "C:" ? ` On ${t.where}.` : ""}</span>
          <span className={`cl-undo ${t.red ? "red" : "amber"}`}>{t.red ? why : "No undo: Windows makes these again"}</span>
        </span>
      </label>
    </li>
  );
}

/** What can't be got back once it's cleared: the row says so itself, not only behind Details. */
const NO_UNDO = new Set(["windowsOld", "recycleBin"]);

/** One thing to clear: what it is, what it frees on the right, and the steps behind Details. */
function CleanupRow({ c }: { c: Cleanup }) {
  const game = c.id.startsWith("game:");
  const final = NO_UNDO.has(c.id) && !!c.note;
  return (
    <Row name={c.title} title={c.title} meta={game ? c.what : final ? c.note : undefined}
      tag={final ? <span className="chip warn">No undo</span> : undefined}
      figure={<RowFigure value={`${c.partial ? "At least " : ""}${spaceText(c.gb)}`} word={c.where ? `on ${c.where}` : "to clear"} />}
      details={<>
        {!game && c.what && <p>{c.what}</p>}
        {c.note && !final && <p className="muted">{c.note}</p>}
        <ol className="fs-steps" aria-label={game ? `How to uninstall ${c.title}` : `How to clear ${c.title}`}>
          {c.how.steps.map((s) => <li key={s}>{s}</li>)}
        </ol>
        {c.how.storageSense && <p className="faint">Storage Sense clears these by itself once it's on.</p>}
      </>} />
  );
}

/**
 * The one change Rig makes here: Windows' own Storage Sense, through the same card as any change Rig makes. It reads
 * the setting first, applies only once approved, and Undo puts it back, here or from Changes.
 */
function StorageSense({ offer, pc, onChanged, toast, onClose }: { offer: StorageSenseOffer; pc: { id: string; name: string }; onChanged: () => Promise<void>; toast: (m: string) => void; onClose: () => void }) {
  const { client } = useActions();
  const word = useMachineWord();
  const [preview, setPreview] = useState<PreviewReply | null>(null);
  const [outcome, setOutcome] = useState<StepOutcome | null>(null);
  const [steps, setSteps] = useState(false);
  const on = outcome?.apply.outcome === "applied" && outcome.undo?.outcome !== "undone";
  const run = async (what: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { toast(`Rig couldn't ${what}, so nothing changed. ${e instanceof Error ? e.message : ""}`.replace(/\s+/g, " ").trim()); }
  };
  const step = helperStep(offer.step);
  const read = () => run("read the setting", async () => {
    if (!client.previewStep || typeof step === "string") return;
    setOutcome(null);
    setPreview(await client.previewStep(pc.id, step, false));
  });
  // Read once, as the card opens.
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; void read(); } });
  // The button that opened the card is gone, so the keyboard moves to the card's first line, not the top of the window.
  const lead = useRef<HTMLParagraphElement>(null);
  useEffect(() => { lead.current?.focus({ preventScroll: true }); }, []);
  const covers = offer.covers.length ? offer.covers.join(" and ").toLowerCase().replace("recycle bin", "Recycle Bin items older than 30 days") : "temporary files";
  if (steps) {
    return <div className="fs-card"><p className="muted">To do it yourself: open Settings, go to System &gt; Storage, and turn on Storage Sense.</p><button className="f-link" type="button" onClick={onClose}>Close</button></div>;
  }
  return (
    <div className="fs-card">
      <p ref={lead} tabIndex={-1} className={`fs-lead ${on ? "fs-on" : "muted"}`}>{on ? "Storage Sense is on" : `Storage Sense is Windows' own cleaner. It clears ${covers} when the drive runs low.`}</p>
      <StepCard step={offer.step} byPerson preview={preview} outcome={outcome} pcName={pc.name} word={word} canApply={client.caps.applyChanges}
        onRead={read}
        onApply={() => run("turn on Storage Sense", async () => {
          if (preview?.outcome !== "ready" || !client.applyStep) return;
          setOutcome({ apply: await client.applyStep(pc.id, preview.nonce, { by: "you", why: "You chose to let Windows free up space by itself." }) });
          await onChanged();
        })}
        onUndo={(force) => run("undo it", async () => {
          if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
          setOutcome({ ...outcome, undo: await client.undoStep(pc.id, outcome.apply.undo.id, force) });
          await onChanged();
        })}
        onDecline={onClose}
        onSteps={() => setSteps(true)} />
    </div>
  );
}
