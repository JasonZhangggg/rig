// Finding big files, in a sheet on Storage: what fills a drive, folder by folder. A folder opens on a press, and a file or
// folder Rig's rule allows can be ticked and sent to the Recycle Bin on Rig's card, with Undo that puts each back.
// Duplicates: the same file in two or three places, newest kept. Everything is read by the helper's worker as the person,
// so it shows only what they could open; Windows', apps' and other accounts' folders are there to see but never ticked.

import { useMemo, useState } from "react";
import { bytesText, dupeWaste, keptShort, parentPath, pathCrumbs, RECYCLE_MAX, type DupeGroup, type DupeRead, type HelperStep, type SpaceEntry, type SpaceFolder } from "@rig/core";
import { ReadFailed, readValue, useAt, useRead } from "../../reads";
import { useActions, useAppSelector } from "../../state";
import { useHere } from "../logs/Recorder";
import { ClearCard } from "./ClearCard";
import { OpenButton, OpenCard } from "../../components/InPlace";
import { Loading } from "../../components/Loading";
import { arrowKeys } from "../../components/modal";

/** "2 years ago", "3 months ago", "today". */
export function agoWords(ms: number | undefined, now = Date.now()): string | null {
  if (!ms) return null;
  const days = Math.floor((now - ms) / 864e5);
  if (days < 1) return "today";
  if (days < 2) return "yesterday";
  if (days < 45) return `${days} days ago`;
  if (days < 365) return `${Math.round(days / 30.4)} months ago`;
  const years = Math.floor(days / 365);
  return `${years === 1 ? "a year" : `${years} years`} ago`;
}

const fileName = (p: string) => p.split("\\").filter(Boolean).pop() ?? p;
const folderOf = (p: string) => p.slice(0, Math.max(3, p.lastIndexOf("\\")));

/** The drives whose folders can be looked through from here: this PC's own, in the Rig app. */
export function useBigDrives(): string[] {
  const { client } = useActions();
  const here = useHere();
  const drives = useAppSelector((c) => c.pc.drives, Object.is);
  if (!here || !client.spaceFolder) return [];
  return [...new Set((drives ?? []).filter((d) => !d.external && !d.blank && d.optane !== "module").flatMap((d) => d.volumes.map((v) => v.match(/^([A-Z]):/i)?.[1]?.toUpperCase()).filter((l): l is string => !!l)))].sort();
}

/** The Find big files sheet: what's biggest, folder by folder, and the files kept twice. */
export function BigFiles({ start }: { /** The drive to open on; Windows' own otherwise. */ start?: string }) {
  const { client } = useActions();
  const [view, setView] = useState<"biggest" | "twice">("biggest");
  const canSend = useCanSend();
  if (!canSend || !client.duplicates) return <div className="st-body"><Biggest start={start} /></div>;
  return (
    <div className="st-body">
      <div className="tabs st-tabs" role="tablist" aria-label="Find big files" onKeyDown={arrowKeys("tab")}>
        {([["biggest", "Biggest"], ["twice", "Duplicates"]] as const).map(([v, l]) => <button key={v} type="button" role="tab" aria-selected={view === v} tabIndex={view === v ? 0 : -1} onClick={() => setView(v)}>{l}</button>)}
      </div>
      {/* Both stay, so what was ticked in one is still ticked after a look at the other. */}
      <div role="tabpanel" aria-label="Biggest" hidden={view !== "biggest"}><Biggest start={start} /></div>
      <div role="tabpanel" aria-label="Duplicates" hidden={view !== "twice"}><Duplicates /></div>
    </div>
  );
}

function useCanSend() {
  const { client } = useActions();
  return useHere() && !!client.previewStep && !!client.applyStep && client.caps.applyChanges;
}

function Biggest({ start }: { start?: string }) {
  const { client } = useActions();
  const letters = useBigDrives(), canSend = useCanSend();
  const system = useAppSelector((c) => c.pc.drives?.find((d) => d.system)?.volumes[0]?.match(/^([A-Z]):/i)?.[1]?.toUpperCase()) ?? letters[0] ?? "C";
  const [path, setPath] = useState(`${start && letters.includes(start) ? start : system}:\\`);
  const [picked, setPicked] = useState<Map<string, number>>(new Map());
  const [card, setCard] = useState<HelperStep | null>(null);
  // Each folder's sizes are kept, so going back up shows them at once.
  const from = useRead<SpaceFolder>(`space:${path}`, letters.length > 0 && ((id) => client.spaceFolder!(id, path)), { onChange: false });
  if (!letters.length) return null;
  const go = (to: string) => { setPath(to); setCard(null); };
  const flip = (e: SpaceEntry) => {
    // An open card is for the picks it was opened with.
    setCard(null);
    setPicked((m) => {
      const n = new Map(m);
      if (n.has(e.path)) n.delete(e.path); else if (n.size < RECYCLE_MAX) n.set(e.path, e.bytes);
      return n;
    });
  };
  const read = readValue(from);
  const pickedBytes = [...picked.values()].reduce((n, b) => n + b, 0);
  const rest = read ? read.entries.length - Math.min(20, read.entries.length) + (read.rest?.count ?? 0) : 0;
  return (
    <section className="bg" aria-label="Biggest on this drive">
      {letters.length > 1 && (
        <div className="bg-drives" role="group" aria-label="Drive">
          {letters.map((l) => <button key={l} type="button" className={`btn sm${path.startsWith(`${l}:`) ? " is-on" : ""}`} aria-pressed={path.startsWith(`${l}:`)} onClick={() => go(`${l}:\\`)}>{l}:</button>)}
        </div>
      )}
      <ol className="bg-crumbs" aria-label="Where you are">
        {pathCrumbs(path).map(([name, to], i, all) => (
          <li key={to}>{i === all.length - 1 ? <span aria-current="location">{name}{read && <span className="num faint">{` ${bytesText(read.bytes)}${read.partial ? " or more" : ""}`}</span>}</span> : <button type="button" onClick={() => go(to)}>{name}</button>}</li>
        ))}
      </ol>
      {from.state === "reading" && <Loading className="fs-tip">{`Sizing what's in ${fileName(path) || path}… big folders take up to half a minute.`}</Loading>}
      <ReadFailed read={from} what="this folder" />
      {from.state === "failed" && parentPath(path) && <p className="fs-note"><button className="f-link" type="button" onClick={() => go(parentPath(path)!)}>Back up</button></p>}
      {read && (
        <ul className={`bg-list${canSend && read.entries.slice(0, 20).some((e) => !e.kept && !e.denied) ? " has-ticks" : ""}`} aria-label={`What's in ${pathCrumbs(read.path).pop()![0]}`}>
          {read.entries.slice(0, 20).map((e) => <EntryRow key={e.path} e={e} most={read.entries[0]?.bytes ?? 1} on={picked.has(e.path)} canSend={canSend} full={picked.size >= RECYCLE_MAX} onOpen={() => go(e.path)} onFlip={() => flip(e)} />)}
          {rest > 0 && (
            <li className="bg-row"><span className="bg-meta">{`And ${rest} smaller ones`}</span><span className="num bg-gb faint">{bytesText(read.entries.slice(20).reduce((n, e) => n + e.bytes, 0) + (read.rest?.bytes ?? 0))}</span></li>
          )}
        </ul>
      )}
      {read && canSend && read.entries.some((e) => e.kept) && <p className="faint fs-tip">What has no tick belongs to Windows or an app, so Rig leaves it.</p>}
      {canSend && (picked.size > 0 || card) && (
        <div className="bg-go">
          <OpenButton id="bg-card" className="btn primary" open={!!card} onToggle={() => setCard(card ? null : { kind: "native", op: { name: "recycle", action: "send", paths: [...picked.keys()] } })}>
            {`Send ${picked.size} to the Recycle Bin, ${bytesText(pickedBytes)}…`}
          </OpenButton>
          {!card && <button className="f-link" type="button" onClick={() => setPicked(new Map())}>Clear picks</button>}
          <span className="faint">You can put them back until you empty the Recycle Bin.</span>
        </div>
      )}
      {card && (
        <OpenCard id="bg-card" className="dc-card"><ClearCard step={card} why="You picked these in Storage's Find big files."
          steps={["Open File Explorer and go to each one.", "Select it and press Delete. It goes to the Recycle Bin."]}
          onDone={() => { setPicked(new Map()); from.again(); }} onClose={() => setCard(null)} /></OpenCard>
      )}
    </section>
  );
}

/** Rig's plain reason for the folders Windows and apps keep. It's said once under the list, not on every row. */
const PLAIN = "Windows' or an app's: Rig leaves it";

function EntryRow({ e, most, on, canSend, full, onOpen, onFlip }: { e: SpaceEntry; most: number; on: boolean; canSend: boolean; full: boolean; onOpen: () => void; onFlip: () => void }) {
  const folder = e.kind === "folder" && !e.denied;
  const ago = agoWords(e.modified);
  const meta = e.denied ? "Your account can't open it" : e.kind === "link" ? "Points to another place" : [folder && e.files != null ? `${e.files.toLocaleString("en-US")} ${e.files === 1 ? "file" : "files"}` : null, ago ? `changed ${ago}` : null].filter(Boolean).join(", ");
  const tickable = canSend && !e.kept && !e.denied;
  return (
    <li className="bg-row">
      {tickable ? <input type="checkbox" checked={on} disabled={!on && full} onChange={onFlip} aria-label={`Pick ${e.name}`} /> : null}
      <span className="bg-name">
        {folder ? <button type="button" onClick={onOpen} aria-label={`Open ${e.name}`}>{e.name}</button> : <b>{e.name}</b>}
        {e.kept && keptShort(e) !== PLAIN ? <span className="bg-meta" title={e.kept}>{keptShort(e)}</span> : meta && <span className="bg-meta">{meta}</span>}
      </span>
      <span className="num bg-gb">{e.partial ? "At least " : ""}{bytesText(e.bytes)}</span>
      <span className="cl-bar" aria-hidden="true"><i style={{ width: `${Math.max(1, (e.bytes / Math.max(1, most)) * 100)}%` }} /></span>
    </li>
  );
}

/** Copies the person unticked, for as long as the window is open: coming back to the page doesn't tick them again. */
const spared = new Set<string>();

/**
 * The copies ticked: every one but the newest of each set, none of a set Rig only sampled, and then as the person chose.
 * The newest copy is never among them, whatever was ticked before it became the newest.
 */
function pickCopies(read: DupeRead | null, chosen: ReadonlyMap<string, boolean>): Set<string> {
  const copies = (read?.groups ?? []).flatMap((g) => g.files.slice(1).map((f) => ({ path: f.path, tick: !g.sampled })));
  const ticked = new Set(copies.filter((c) => c.tick).slice(0, RECYCLE_MAX).map((c) => c.path));
  return new Set(copies.filter((c) => chosen.get(c.path) ?? ticked.has(c.path)).slice(0, RECYCLE_MAX).map((c) => c.path));
}

/** The same file in two or three places: the newest copy kept, the others ticked (never one Rig only sampled). */
function Duplicates() {
  const { client } = useActions();
  // Comparing takes up to half a minute, so it's looked for only once asked.
  const [asked, setAsked] = useState(false);
  const from = useRead<DupeRead>("duplicates", asked && ((id) => client.duplicates!(id)), { onChange: false });
  const read = readValue(from);
  // Every tick the person gave or took away, by file. A fresh answer is ticked anew, but never over their own choice.
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(() => new Map([...spared].map((p) => [p, false])));
  const [card, setCard] = useState<HelperStep | null>(null);
  const picked = useMemo(() => pickCopies(read, chosen), [read, chosen]);
  const at = useAt(from.state === "read" ? from.at : 0);
  const sizeOf = (p: string) => read?.groups.find((g) => g.files.some((f) => f.path === p))?.bytes ?? 0;
  const pickedBytes = [...picked].reduce((n, p) => n + sizeOf(p), 0);
  const flip = (p: string) => {
    if (!picked.has(p) && picked.size >= RECYCLE_MAX) return;
    // An open card is for the copies it was opened with.
    setCard(null);
    if (picked.has(p)) spared.add(p); else spared.delete(p);
    setChosen((m) => new Map(m).set(p, !picked.has(p)));
  };
  return (
    <div className="dp" role="group" aria-label="Duplicates">
      <div className="dp-head">
        {read && read.groups.length > 0 && <span className="faint">{`${read.groups.length} ${read.groups.length === 1 ? "set" : "sets"}, ${bytesText(dupeWaste(read.groups))} in extra copies`}</span>}
      </div>
      {from.state === "off" && (
        <p className="fs-note"><span className="faint">The same file in two places, like a video in Downloads and in Videos, takes its space twice.</span>
          <button className="btn sm" type="button" onClick={() => setAsked(true)}>Find duplicates</button></p>
      )}
      {from.state === "reading" && <Loading className="fs-tip">Comparing your files… this takes up to half a minute.</Loading>}
      {from.state === "read" && from.checking && <Loading className="fs-tip">{`Comparing your files again… this list is from ${at}.`}</Loading>}
      <ReadFailed read={from} what="your files to compare them" />
      {read && read.groups.length === 0 && <p className="muted fs-tip">{`No duplicates of 20 MB or more in ${read.looked.join(" and ") || "your folders"}.`}</p>}
      {read && read.groups.length > 0 && (
        <>
          <p className="faint fs-tip">{`Looked in ${read.looked.join(" and ")}, for files of 20 MB and up.${read.partial ? " It ran out of time before it compared everything." : ""} The newest copy of each stays.`}</p>
          <ul className="dp-sets" aria-label="Sets of duplicates">
            {read.groups.map((g) => <DupeSet key={g.files[0].path} g={g} picked={picked} onFlip={flip} />)}
          </ul>
          {(picked.size > 0 || card) && (
            <div className="bg-go">
              <OpenButton id="dp-card" className="btn primary" open={!!card} onToggle={() => setCard(card ? null : { kind: "native", op: { name: "recycle", action: "send", paths: [...picked] } })}>
                {`Send ${picked.size} ${picked.size === 1 ? "copy" : "copies"} to the Recycle Bin, ${bytesText(pickedBytes)}…`}
              </OpenButton>
              <span className="faint">You can put them back until you empty the Recycle Bin.</span>
            </div>
          )}
          {card && (
            <OpenCard id="dp-card" className="dc-card"><ClearCard step={card} why="You picked these extra copies in Storage's Duplicates."
              steps={["Open File Explorer and go to each copy.", "Select it and press Delete. It goes to the Recycle Bin."]}
              onDone={(apply) => { if (apply.outcome === "applied") from.again(); }} onClose={() => setCard(null)} /></OpenCard>
          )}
        </>
      )}
    </div>
  );
}

function DupeSet({ g, picked, onFlip }: { g: DupeGroup; picked: Set<string>; onFlip: (path: string) => void }) {
  const name = fileName(g.files[g.files.length - 1].path).replace(/ \(\d+\)(?=\.[^.]+$)/, "");
  return (
    <li className="dp-set">
      <p className="dp-set-top"><b>{name}</b><span className="faint">{`${bytesText(g.bytes)} each, ${g.files.length} copies`}{g.sampled ? ", the same where Rig compared them" : ""}</span></p>
      <ul className="dp-copies" aria-label={`Copies of ${name}`}>
        {g.files.map((f, i) => (
          <li key={f.path}>
            <label>
              {i === 0 ? <span /> : <input type="checkbox" checked={picked.has(f.path)} onChange={() => onFlip(f.path)} aria-label={`Send ${f.path} to the Recycle Bin`} />}
              <span className="dp-path" title={f.path}><bdi>{folderOf(f.path)}\{fileName(f.path)}</bdi></span>
              {i === 0 ? <span className="dp-keep">Keep (newest)</span> : <span className="faint">{agoWords(f.modified) ?? ""}</span>}
            </label>
          </li>
        ))}
      </ul>
    </li>
  );
}
