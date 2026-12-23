import { useEffect, useId, useRef, useState } from "react";
import { CLEANUP_WORDS, cleanTiles, clearSteps, clearWords, freeSpaceWords, freeUpSpace, helperStep, redWhy, spaceText, TILE_ROWS, type CleanTile, type Cleanup, type CleanupRead, type DriveMap, type HelperStep, type PreviewReply, type StepOutcome, type StorageSenseOffer } from "@rig/core";
import { useHere } from "../logs/Recorder";
import { ClearCard } from "./ClearCard";
import { ListSection, Row, RowFigure, Rows } from "../../components/Rows";
import { numbered } from "../../components/Lede";
import { StepCard } from "../../components/change";
import { ReadFailed, useRead } from "../../reads";
import { useActions, useAppSelector, useMachineWord } from "../../state";
import { OpenButton, OpenCard } from "../../components/InPlace";
import { Loading } from "../../components/Loading";
import { useRunning } from "./StaySheet";

/** How many safe rows show before "Show all". */
const TOP = 3;
/** Where most of the safe ones are cleared, so the person can tick them together. */
const TOGETHER = "Most of these are in Settings > System > Storage > Temporary files, so you can tick them all at once.";

/** Where Rig's own cards for clearing can run: in the Rig app, on this PC. */
function useCanClear() {
  const { client } = useActions();
  return useHere() && !!client.previewStep && !!client.applyStep && client.caps.applyChanges;
}
const useCleanup = () => { const { client } = useActions(); return useRead<CleanupRead>("cleanupSizes", client.cleanupSizes && ((id) => client.cleanupSizes!(id))); };
const systemOf = (drives: DriveMap[]) => drives.find((d) => d.system);
const letterOf = (d: DriveMap | undefined) => d?.volumes[0]?.match(/^[A-Z]:/i)?.[0].toUpperCase() ?? "C:";

/** What clearing comes to, for its line on the page: how much its button frees as it opens, and what those are. */
export function useClearLine(): { figure: string | null; meta: string; failed?: boolean } {
  const drives = useAppSelector((c) => c.pc.drives, Object.is) ?? [];
  const pcName = useAppSelector((c) => c.pc.name, Object.is);
  const from = useCleanup(), canClear = useCanClear();
  const usual = "Temporary files, old update files and crash reports";
  if (from.state === "off") return { figure: null, meta: `Only in the Rig app on ${pcName}` };
  if (from.state === "reading") return { figure: null, meta: usual };
  if (from.state === "failed") return { figure: null, meta: "Rig couldn't read what's safe to clear", failed: true };
  if (!canClear) { const { safeGb } = freeUpSpace(from.value, drives, Date.now()); return { figure: safeGb < 1 ? "Little to clear" : `About ${spaceText(Math.round(safeGb))}`, meta: usual }; }
  const tiles = cleanTiles(from.value.sizes, letterOf(systemOf(drives)));
  const { tickedGb } = clearWords(tiles, new Set(tiles.filter((t) => t.ticked).map((t) => t.id)), null);
  return { figure: tickedGb < 0.1 ? "Little to clear" : spaceText(tickedGb), meta: usual };
}

/**
 * The Clear leftovers sheet: what's safe to clear, how much each frees, and how. On this PC Rig clears Windows' own
 * leftovers itself, each run through its own card; the rest, and other PCs, get the steps in Windows' own tools. Storage
 * Sense turns on through a card too: read first, applied only once the person approves, and undone from there or Changes.
 */
export function FreeSpace({ onLeave }: { onLeave: () => void }) {
  const { ask } = useActions();
  const pcName = useAppSelector((c) => c.pc.name, Object.is);
  const drives = useAppSelector((c) => c.pc.drives, Object.is);
  const from = useCleanup(), canClear = useCanClear();
  const [lookOpen, setLookOpen] = useState(false);
  const lookId = useId();
  if (from.state === "off") {
    return (
      <div className="st-body">
        <p className="sm-detail">Rig sees what's safe to clear only in the Rig app on {pcName}.</p>
        <p className="st-end"><button className="btn sm" type="button" onClick={() => { onLeave(); ask(`What can I safely remove to free up space on ${pcName}?`, { fresh: true }); }}>Ask Rig</button></p>
      </div>
    );
  }
  if (from.state !== "read") {
    return (
      <div className="st-body" aria-busy={from.checking || undefined}>
        {from.state === "reading" && <Loading className="sm-detail">Checking what's safe to clear…</Loading>}
        <ReadFailed read={from} what="what's safe to clear" />
      </div>
    );
  }
  const plan = freeUpSpace(from.value, drives ?? [], Date.now());
  const safe = plan.items.filter((i) => i.safety === "safe" && !(canClear && TILE_ROWS.has(i.id))), look = plan.items.filter((i) => i.safety === "look");
  return (
    <div className="st-body">
      <ReadFailed read={from} what="what's safe to clear" />
      {canClear ? <ClearSpace read={from.value} plan={plan} drives={drives ?? []} again={from.again} /> : <p className="st-big">{numbered(freeSpaceWords(plan).headline)}</p>}
      {safe.length > 0 && (
        <section className="st-figs" aria-label={canClear ? "Clear yourself" : "Safe to clear"}>
          <h3 className="st-h">{canClear ? "Clear yourself, since Windows is using these" : "Safe to clear"}</h3>
          <ListSection label={canClear ? "Clear yourself" : "Safe to clear"} first={TOP} className="fs-safe"
            after={(all) => all && safe.filter((c) => c.how.steps[0]?.includes("Temporary files")).length > 1 && <p className="faint fs-tip">{TOGETHER}</p>}>
            {safe.map((c) => <CleanupRow key={c.id} c={c} />)}
          </ListSection>
        </section>
      )}
      {look.length > 0 && <LookFirst look={look} gb={plan.lookGb} open={lookOpen} onToggle={() => setLookOpen(!lookOpen)} id={lookId} />}
      <Sense offer={plan.storageSense} />
    </div>
  );
}

/** Letting Windows do this by itself from now on, while that's off. The offer stays while its card is open, to show how it went. */
function Sense({ offer }: { offer: StorageSenseOffer | null }) {
  const { toast, refreshChanges } = useActions();
  const pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name }));
  const [open, setOpen] = useState<StorageSenseOffer | null>(null);
  if (!offer && !open) return null;
  return (
    <section className="st-figs" aria-label="Let Windows do this by itself">
      <div className="st-ask">
        <p><b>Let Windows do this by itself</b><span>Storage Sense clears leftovers when the drive runs low.</span></p>
        <OpenButton id="fs-sense" open={!!open} onToggle={() => setOpen(open ? null : offer)}>Turn on Storage Sense…</OpenButton>
      </div>
      {open && <OpenCard id="fs-sense" className="dc-card"><StorageSense offer={open} pc={pc} onChanged={refreshChanges} toast={toast} onClose={() => setOpen(null)} /></OpenCard>}
    </section>
  );
}

/** Games not played in months and old downloads: folded, as one line with their total. */
function LookFirst({ look, gb, open, onToggle, id }: { look: Cleanup[]; gb: number; open: boolean; onToggle: () => void; id: string }) {
  return (
    <div className="fs-look">
      <button className="f-link fs-look-btn" type="button" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        {`${look.length} bigger ${look.length === 1 ? "thing" : "things"} to check yourself, ${spaceText(gb)}`}
      </button>
      <div id={id} hidden={!open}>
        <p className="faint fs-tip">Games you haven't played in months and old downloads. Look before you remove them. Find big files, on the Storage page, sends files you pick to the Recycle Bin.</p>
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
 * On this PC with the Rig app: the places Rig clears itself, each with a tick, the drive's free space now and once they're
 * cleared, and one press that brings Rig's cards in their place: Windows' caches on one amber card, the previous Windows
 * and the Recycle Bin each on a red card of their own.
 */
function ClearSpace({ read, plan, drives, again }: { read: CleanupRead; plan: ReturnType<typeof freeUpSpace>; drives: DriveMap[]; again: () => void }) {
  const sys = systemOf(drives), letter = letterOf(sys);
  const tiles = cleanTiles(read.sizes, letter);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(tiles.filter((t) => t.ticked).map((t) => t.id)));
  const [opened, setOpened] = useState<Opened | null>(null);
  const system = sys?.freeGb != null ? { letter, freeGb: sys.freeGb } : null;
  const on = new Set([...ticked].filter((id) => tiles.some((t) => t.id === id)));
  const w = clearWords(tiles, on, system);
  const flip = (id: string) => setTicked((t) => { const n = new Set(t); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  // Once every card is put away, the list comes back.
  const shut = (f: (o: Opened) => Opened) => setOpened((o) => { const n = o && f(o); return n && (n.amber || n.red.length) ? n : null; });
  const count = on.size, gains = system && w.afterGb != null && w.afterGb - system.freeGb >= 0.1;
  const keep = tiles.filter((t) => !t.red), gone = tiles.filter((t) => t.red);
  const list = (label: string, some: CleanTile[]) => <ul className="cl-list" aria-label={label}>{some.map((t) => <Tile key={t.id} t={t} on={on.has(t.id)} onFlip={() => flip(t.id)} />)}</ul>;
  return (
    <>
      {system && (
        <p className="st-big" aria-live="polite">
          <b>{spaceText(system.freeGb)}</b> free on {letter}{gains && !opened && <>, <b className="is-gain">{spaceText(w.afterGb!)}</b> once these are cleared</>}
        </p>
      )}
      {tiles.length === 0 && <p className="sm-detail">Not much to clear. Windows' own leftovers take less than 1 GB.</p>}
      {!opened && keep.length > 0 && <section className="st-figs" aria-label="Windows makes these again"><h3 className="st-h">Windows makes these again as it needs them</h3>{list("Windows makes these again", keep)}</section>}
      {!opened && gone.length > 0 && <section className="st-figs" aria-label="These can't come back"><h3 className="st-h">These can't come back</h3>{list("These can't come back", gone)}</section>}
      {opened ? (
        <button type="button" className="f-link cl-back" aria-expanded aria-controls="cl-cards" onClick={() => { setOpened(null); again(); }}>
          <span aria-hidden="true">‹ </span>Back to the list
        </button>
      ) : tiles.length > 0 && (
        <div className="cl-go">
          <button type="button" className="btn primary" aria-expanded={false} disabled={count === 0} onClick={() => setOpened({ ...clearSteps(tiles, on), titles: Object.fromEntries(tiles.map((t) => [t.id, t.title])) })}>
            {count === 0 ? "Clear…" : `Clear ${count} ${count === 1 ? "place" : "places"}${w.tickedGb >= 0.1 ? `, ${spaceText(w.tickedGb)}` : ""}…`}
          </button>
          <span className="faint">There's no undo, so Rig's card asks first.</span>
        </div>
      )}
      {opened && (
        <OpenCard id="cl-cards" className="cl-cards dc-card">
          {opened.amber && (
            <ClearCard step={opened.amber} why="You chose to clear these from Storage's Clear leftovers."
              steps={["Open Settings, then go to System > Storage > Temporary files.", "Tick the ones you want, then choose Remove files."]}
              onDone={again} onClose={() => shut((o) => ({ ...o, amber: null }))} />
          )}
          {opened.red.map((r) => (
            <div key={r.id} className="cl-own">
              <p className="cl-own-head"><span className="chip bad">On its own card</span> {opened.titles[r.id]} can't come back, so Rig asks about it by itself.</p>
              <ClearCard step={r.step} why="You chose to clear this from Storage's Clear leftovers." steps={ownSteps(plan, r.id)}
                onDone={again} onClose={() => shut((o) => ({ ...o, red: o.red.filter((x) => x.id !== r.id) }))} />
            </div>
          ))}
        </OpenCard>
      )}
    </>
  );
}

/** One place to clear: a tick, what it is, its size, and in red what's lost when it can't come back. */
function Tile({ t, on, onFlip }: { t: CleanTile; on: boolean; onFlip: () => void }) {
  const size = t.gb == null ? CLEANUP_WORDS.windowsDecides : `${t.partial ? "At least " : ""}${spaceText(t.gb)}`;
  const why = t.red ? redWhy(t)?.replace(/^Can't come back: (.)/, (_, c: string) => c.toUpperCase()) : null;
  return (
    <li className="cl-tile">
      <label>
        <input type="checkbox" checked={on} onChange={onFlip} aria-label={`${t.title}, ${size}`} />
        <span className="cl-tile-main">
          <b>{t.title}</b>
          <span className="cl-tile-what">{t.what}{t.where && t.where !== "C:" ? ` On ${t.where}.` : ""}</span>
          {why && <span className="cl-undo">{why}</span>}
        </span>
        <span className={`num cl-tile-gb${t.gb == null ? " faint" : ""}`}>{size}</span>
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
  const step = helperStep(offer.step), running = useRunning();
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
        onApply={() => run("turn on Storage Sense", () => running(async () => {
          if (preview?.outcome !== "ready" || !client.applyStep) return;
          setOutcome({ apply: await client.applyStep(pc.id, preview.nonce, { by: "you", why: "You chose to let Windows free up space by itself." }) });
          await onChanged();
        }))}
        onUndo={(force) => run("undo it", () => running(async () => {
          if (outcome?.apply.outcome !== "applied" || !client.undoStep) return;
          setOutcome({ ...outcome, undo: await client.undoStep(pc.id, outcome.apply.undo.id, force) });
          await onChanged();
        }))}
        onDecline={onClose}
        onSteps={() => setSteps(true)} />
    </div>
  );
}
