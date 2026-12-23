// Biggest on this drive: what fills a drive, folder by folder, below the top level. A map of the folder (each block sized
// to what it holds) and the list beside it; a folder opens on a press, and a file or folder Rig's rule allows can be
// ticked and sent to the Recycle Bin on Rig's card, with Undo that puts each back. Duplicates: the same file in two or
// three places, newest kept. Everything is read by the helper's worker as the person, so it shows only what they could
// open; Windows', apps' and other accounts' folders are there to see but never ticked.

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { bytesText, dupeWaste, parentPath, pathCrumbs, RECYCLE_MAX, type DupeGroup, type DupeRead, type HelperStep, type SpaceEntry, type SpaceFolder } from "@rig/core";
import { ReadFailed, readValue, useAt, useRead } from "../../reads";
import { useActions, useAppSelector } from "../../state";
import { useHere } from "../logs/Recorder";
import { ClearCard } from "./ClearCard";
import { OpenButton, OpenCard } from "../../components/InPlace";
import { Loading } from "../../components/Loading";

export const BIGGEST_ID = "biggest-on-drive";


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

export interface Box { x: number; y: number; w: number; h: number; i: number }

/**
 * A squarified map: each value gets a rectangle in a w by h box with an area in proportion to it, kept as close to square
 * as it can (Bruls, Huizing and van Wijk). Values biggest first; zero and negative values get none.
 */
export function squarify(values: number[], w: number, h: number): Box[] {
  const items = values.map((v, i) => ({ v: Math.max(0, v), i })).filter((x) => x.v > 0);
  const total = items.reduce((n, x) => n + x.v, 0);
  if (!total || w <= 0 || h <= 0) return [];
  const scale = (w * h) / total;
  const out: Box[] = [];
  let x = 0, y = 0, rw = w, rh = h;
  let row: { v: number; i: number }[] = [];
  const worst = (r: { v: number }[], side: number) => {
    const s = r.reduce((n, a) => n + a.v * scale, 0);
    const max = Math.max(...r.map((a) => a.v * scale)), min = Math.min(...r.map((a) => a.v * scale));
    return Math.max((side * side * max) / (s * s), (s * s) / (side * side * min));
  };
  const lay = (r: { v: number; i: number }[]) => {
    const s = r.reduce((n, a) => n + a.v * scale, 0);
    if (rw >= rh) {
      const cw = s / rh;
      let cy = y;
      for (const a of r) { const ch = (a.v * scale) / cw; out.push({ x, y: cy, w: cw, h: ch, i: a.i }); cy += ch; }
      x += cw; rw -= cw;
    } else {
      const ch = s / rw;
      let cx = x;
      for (const a of r) { const cw = (a.v * scale) / ch; out.push({ x: cx, y, w: cw, h: ch, i: a.i }); cx += cw; }
      y += ch; rh -= ch;
    }
  };
  for (const it of items) {
    const side = Math.min(rw, rh);
    if (row.length === 0 || worst([...row, it], side) <= worst(row, side)) row.push(it);
    else { lay(row); row = [it]; }
  }
  if (row.length) lay(row);
  return out;
}

const fileName = (p: string) => p.split("\\").filter(Boolean).pop() ?? p;
const folderOf = (p: string) => p.slice(0, Math.max(3, p.lastIndexOf("\\")));

export function Biggest() {
  const { client } = useActions();
  const here = useHere();
  const drives = useAppSelector((c) => c.pc.drives, Object.is);
  const letters = [...new Set((drives ?? []).filter((d) => !d.external && !d.blank).flatMap((d) => d.volumes.map((v) => v.match(/^([A-Z]):/i)?.[1]?.toUpperCase()).filter((l): l is string => !!l)))].sort();
  const system = drives?.find((d) => d.system)?.volumes[0]?.match(/^([A-Z]):/i)?.[1]?.toUpperCase() ?? letters[0] ?? "C";
  const [path, setPath] = useState(`${system}:\\`);
  const [picked, setPicked] = useState<Map<string, number>>(new Map());
  const [card, setCard] = useState<HelperStep | null>(null);
  const can = here && !!client.spaceFolder;
  const canSend = can && !!client.previewStep && !!client.applyStep && client.caps.applyChanges;

  // Each folder's sizes are kept, so going back up shows them at once.
  const from = useRead<SpaceFolder>(`space:${path}`, can && ((id) => client.spaceFolder!(id, path)), { onChange: false });

  if (!can || !letters.length) return null;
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
  return (
    <section className="card fs bg-card" id={BIGGEST_ID} aria-labelledby="bg-h">
      <div className="fs-top">
        <div className="fs-head">
          <h2 id="bg-h" className="fs-label">Biggest on this drive</h2>
          <p className="fs-big">{read ? <>{pathCrumbs(read.path).pop()![0]} holds <span className="n">{bytesText(read.bytes)}</span>{read.partial ? " or more" : ""}</> : "What fills each folder"}</p>
        </div>
        {letters.length > 1 && (
          <div className="bg-drives" role="group" aria-label="Drive">
            {letters.map((l) => <button key={l} type="button" className={`btn sm${path.startsWith(`${l}:`) ? " is-on" : ""}`} aria-pressed={path.startsWith(`${l}:`)} onClick={() => go(`${l}:\\`)}>{l}:</button>)}
          </div>
        )}
      </div>
      <ol className="bg-crumbs" aria-label="Where you are">
        {pathCrumbs(path).map(([name, to], i, all) => (
          <li key={to}>{i === all.length - 1 ? <span aria-current="location">{name}</span> : <button type="button" onClick={() => go(to)}>{name}</button>}</li>
        ))}
      </ol>
      {from.state === "reading" && <Loading className="fs-tip">{`Sizing what's in ${fileName(path) || path}… big folders take up to half a minute.`}</Loading>}
      <ReadFailed read={from} what="this folder" />
      {from.state === "failed" && parentPath(path) && <p className="fs-note"><button className="f-link" type="button" onClick={() => go(parentPath(path)!)}>Back up</button></p>}
      {read && <FolderMap read={read} picked={picked} onOpen={go} onFlip={flip} />}
      {read && (
        <ul className="bg-list" aria-label={`What's in ${pathCrumbs(read.path).pop()![0]}`}>
          {read.entries.slice(0, 20).map((e) => <EntryRow key={e.path} e={e} most={read.entries[0]?.bytes ?? 1} on={picked.has(e.path)} canSend={canSend} full={picked.size >= RECYCLE_MAX} onOpen={() => go(e.path)} onFlip={() => flip(e)} />)}
          {(read.entries.length > 20 || read.rest) && (
            <li className="bg-row"><span /><span className="bg-meta">{`And ${read.entries.length - Math.min(20, read.entries.length) + (read.rest?.count ?? 0)} smaller ones`}</span><span /><span className="num bg-gb faint">{bytesText(read.entries.slice(20).reduce((n, e) => n + e.bytes, 0) + (read.rest?.bytes ?? 0))}</span></li>
          )}
        </ul>
      )}
      {canSend && (picked.size > 0 || card) && (
        <div className="bg-go">
          <OpenButton id="bg-card" className="btn primary" open={!!card} onToggle={() => setCard(card ? null : { kind: "native", op: { name: "recycle", action: "send", paths: [...picked.keys()] } })}>
            {`Send ${picked.size} to the Recycle Bin, ${bytesText(pickedBytes)}…`}
          </OpenButton>
          {!card && <button className="f-link" type="button" onClick={() => setPicked(new Map())}>Clear picks</button>}
          <span className="faint">They wait in the Recycle Bin, so you can put them back until you empty it.</span>
        </div>
      )}
      {card && (
        <OpenCard id="bg-card"><ClearCard step={card} why="You picked these on the storage map's Biggest on this drive."
          steps={["Open File Explorer and go to each one.", "Select it and press Delete. It goes to the Recycle Bin."]}
          onDone={() => { setPicked(new Map()); from.again(); }} onClose={() => setCard(null)} /></OpenCard>
      )}
      {canSend && client.duplicates && <Duplicates />}
    </section>
  );
}

/** The folder as a map: a block per child sized to what it holds. A folder opens on a press; a file can be ticked. */
function FolderMap({ read, picked, onOpen, onFlip }: { read: SpaceFolder; picked: Map<string, number>; onOpen: (path: string) => void; onFlip: (e: SpaceEntry) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = 220;
  const shown = read.entries.filter((e) => e.bytes > 0).slice(0, 24);
  const restBytes = read.entries.slice(24).reduce((n, e) => n + e.bytes, 0) + (read.rest?.bytes ?? 0);
  const values = [...shown.map((e) => e.bytes), restBytes];
  const boxes = squarify(values, w, H);
  const total = values.reduce((n, v) => n + v, 0) || 1;
  return (
    <div ref={box} className="bg-map" role="img" aria-label={`Map of ${pathCrumbs(read.path).pop()![0]}: ${shown.slice(0, 3).map((e) => `${e.name} ${bytesText(e.bytes)}`).join(", ")}`}>
      {boxes.map((b) => {
        const e = shown[b.i];
        const share = values[b.i] / total;
        const tone = e ? (share > 0.25 ? 0 : share > 0.1 ? 1 : share > 0.03 ? 2 : 3) : 3;
        const big = b.w > 70 && b.h > 34;
        const style = { left: b.x, top: b.y, width: b.w, height: b.h };
        if (!e) return <div key="rest" className="bg-block t3" style={style} title={`Smaller ones, ${bytesText(restBytes)}`} aria-hidden="true">{big && <><b>Smaller ones</b><span>{bytesText(restBytes)}</span></>}</div>;
        const folder = e.kind === "folder" && !e.denied;
        return (
          <div key={e.path} aria-hidden="true" title={`${e.name}, ${bytesText(e.bytes)}${e.kept ? ` (${e.kept})` : ""}`}
            className={`bg-block t${tone}${folder ? " is-folder" : ""}${e.kept ? " is-kept" : ""}${picked.has(e.path) ? " is-picked" : ""}`} style={style}
            onClick={() => (folder ? onOpen(e.path) : !e.kept && onFlip(e))}>
            {big && <><b>{e.name}</b><span>{bytesText(e.bytes)}{e.partial ? "+" : ""}</span></>}
          </div>
        );
      })}
    </div>
  );
}

/** Why a row has no tick, in a few words; the whole reason is its tooltip. */
function keptShort(e: SpaceEntry): string {
  if (e.kind === "link") return "Points to another place";
  if (/whole account|Users folder/.test(e.kept ?? "")) return "Holds whole accounts: open it to pick inside";
  if (/whole drive/.test(e.kept ?? "")) return "A whole drive";
  return "Windows' or an app's: Rig leaves it";
}

function EntryRow({ e, most, on, canSend, full, onOpen, onFlip }: { e: SpaceEntry; most: number; on: boolean; canSend: boolean; full: boolean; onOpen: () => void; onFlip: () => void }) {
  const folder = e.kind === "folder" && !e.denied;
  const ago = agoWords(e.modified);
  const meta = e.denied ? "Your account can't open it" : e.kind === "link" ? "Points to another place" : [folder && e.files != null ? `${e.files.toLocaleString("en-US")} ${e.files === 1 ? "file" : "files"}` : null, ago ? `changed ${ago}` : null].filter(Boolean).join(", ");
  const tickable = canSend && !e.kept && !e.denied;
  return (
    <li className="bg-row">
      {tickable ? <input type="checkbox" checked={on} disabled={!on && full} onChange={onFlip} aria-label={`Pick ${e.name}`} /> : <span />}
      <span className="bg-name">
        {folder ? <button type="button" onClick={onOpen} aria-label={`Open ${e.name}`}>{e.name}</button> : <b>{e.name}</b>}
        {e.kept ? <span className="bg-meta kept" title={e.kept}>{keptShort(e)}</span> : meta && <span className="bg-meta">{meta}</span>}
      </span>
      <span className="bg-size"><span className="cl-bar" aria-hidden="true"><i style={{ width: `${Math.max(2, (e.bytes / Math.max(1, most)) * 100)}%` }} /></span></span>
      <span className="num bg-gb">{e.partial ? "At least " : ""}{bytesText(e.bytes)}</span>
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
    <div className="dp" role="group" aria-labelledby="dp-h">
      <div className="dp-head">
        <h3 id="dp-h">Duplicates</h3>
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
            <OpenCard id="dp-card"><ClearCard step={card} why="You picked these extra copies in the storage map's Duplicates."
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
