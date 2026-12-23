// Your parts: one short list where the person fixes what Rig read about their PC and adds what it can't see. A name
// typed here wins over what Windows says, everywhere Rig shows the part (partEdits.ts), and Reset takes it back.
// Each part can also get its manual: a link to the maker's PDF, or a PDF from the person's files.
// Opened from Customize on My PC, and once by itself when Rig first opens on a PC (PartsAsk).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  addedKey, addedKinds, caseIdFor, coolerIdFor, coolers, editKind, makerAndModel, makerName, type AddedKind, type ManualKind,
  type ManualTarget, type PartEdits, type PC, type Picks,
} from "@rig/core";
import { isInert, useModal } from "../components/modal";
import { useApp, useUI } from "../state";
import { useAi } from "../ai/store";
import { PickPdf } from "../manuals/ManualCard";
import { useManuals } from "../manuals/useManuals";
import { busy, jobText } from "../manuals/words";
import { openManual } from "../manuals/viewerState";
import { isPlaceholderName } from "./partNames";
import { canPick } from "./gpu/CardPick";

/** One row of the list: a part Rig read, or one the person added. */
export interface EditRow {
  /** The key its edit is kept under (PartEdits). */
  key: string;
  /** What it is: "Motherboard", "Drive". */
  type: string;
  /** The name shown now, the person's or Rig's. Empty when neither has one. */
  name: string;
  /** What Rig read, to show when the person's name is taken back. */
  read: string;
  /** The person named it. */
  edited: boolean;
  /** Only the person named it, so Remove takes it away. */
  added: boolean;
  /** The maker Rig read, to look its manual up by. */
  maker?: string;
  manual: ManualKind;
}

const kindOfPart: Record<string, ManualKind> = { motherboard: "motherboard", board: "motherboard", chassis: "laptop", gpu: "gpu", ram: "memory", ssd: "storage", case: "case", psu: "psu", cooler: "cooler" };
/** Parts that aren't one thing to name: the fans Rig reads, a laptop's battery, and the system drive (each drive has its own row). */
const skip = new Set(["fans", "battery"]);

/** The rows, in the order My PC lists the parts, with the cooler, case and power supply a desktop always has, then what the person added. */
export function editRows(pc: Pick<PC, "kind" | "parts" | "drives" | "edits" | "picks">): EditRow[] {
  const parts = pc.parts ?? {};
  const edits = pc.edits ?? {};
  const rows: EditRow[] = [];
  const shown = (n: string | undefined) => (n && !isPlaceholderName(n) ? n : "");
  const drives = (pc.drives ?? []).filter((d) => d.model !== "Other drives" && !d.external);
  for (const [key, p] of Object.entries(parts)) {
    if (skip.has(key) || p.added || (key === "ssd" && drives.length)) continue;
    const read = shown(p.detected?.name ?? p.name);
    rows.push({ key, type: p.type, name: shown(p.name), read, edited: !!edits[key]?.name, added: false, maker: p.maker, manual: kindOfPart[key] ?? "other" });
    // Every drive after the processor's neighbours, where Storage would be.
    if (key === "ram") pushDrives();
  }
  if (!rows.some((r) => r.key.startsWith("drive:"))) pushDrives();
  function pushDrives() {
    for (const d of drives) {
      const read = d.detectedModel ?? d.model;
      const key = `drive:${read}`;
      rows.push({ key, type: d.system ? "Drive with Windows" : "Drive", name: d.model, read, edited: !!edits[key]?.name, added: false, manual: "storage" });
    }
  }
  // The cooler Windows can't name: the model the person picked elsewhere, if any, is what Rig goes by.
  const picked = pc.picks?.cooler ? coolers[pc.picks.cooler]?.model ?? "" : "";
  if (pc.kind !== "laptop" && !parts.cooler) rows.splice(Math.min(rows.length, 1), 0, { key: "cooler", type: "CPU cooler", name: "", read: picked, edited: false, added: false, manual: "cooler" });
  for (const [key, p] of Object.entries(parts)) {
    if (!p.added) continue;
    const kind = editKind(key, edits[key]);
    const own = key === "cooler" || key === "case" || key === "psu";
    const row: EditRow = { key, type: p.type, name: p.name, read: "", edited: true, added: !own, maker: p.maker, manual: addedKinds.find((k) => k.kind === kind)?.manual ?? "other" };
    if (key === "cooler") rows.splice(Math.min(rows.length, 1), 0, row); else rows.push(row);
  }
  return rows;
}

/** The cooler the 3D view draws: Rig's guess, air or liquid, as Customize shows it. A model picked elsewhere counts as its kind. */
export function coolerKindOf(pick: string | undefined): "guess" | "air" | "liquid" {
  if (!pick) return "guess";
  if (pick === "air" || pick === "liquid") return pick;
  return coolers[pick]?.kind === "aio" ? "liquid" : coolers[pick] ? "air" : "guess";
}

/** The edits and picks after one part's name changes: a cooler or case Rig has a drawing of draws as that model. */
export function withName(pc: Pick<PC, "edits" | "picks">, key: string, name: string | null, kind?: AddedKind): { edits: PartEdits; picks?: Picks } {
  const edits: PartEdits = { ...pc.edits };
  if (name) edits[key] = { name, ...(kind ? { kind } : {}) }; else delete edits[key];
  if (key !== "cooler" && key !== "case") return { edits };
  const picks: Picks = { ...pc.picks };
  const id = name ? (key === "cooler" ? coolerIdFor(name) : caseIdFor(name)) : undefined;
  const was = picks[key];
  // A model Rig has a drawing of is drawn; a name it hasn't takes away a model drawn for an earlier name, not "air" or "liquid".
  if (id) picks[key] = id;
  else if (was && was !== "air" && was !== "liquid") delete picks[key];
  return { edits, picks };
}

/** The part a manual is kept under: its key, in the letters Rig's server takes. */
const manualPart = (key: string) => key.replace(/[^\w.:-]+/g, "-").slice(0, 64);

/** "Your parts": every part with its name to fix, a manual to add, and a way to add a part Rig missed. */
export function PartsEditor({ first, onClose }: { first?: boolean; onClose: () => void }) {
  const { pc, client, toast } = useApp();
  const box = useRef<HTMLDivElement>(null);
  useModal(box, true);
  // Escape closes this and nothing under it; while another dialog is in front, that one hears it.
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || isInert(box.current)) return;
      e.preventDefault(); e.stopPropagation(); onClose();
    };
    document.addEventListener("keydown", esc, true);
    return () => document.removeEventListener("keydown", esc, true);
  });
  const save = (patch: { edits: PartEdits; picks?: Picks }) => client.rename(pc.id, patch).catch(() => toast("Couldn't save that. Try again."));
  const rows = editRows(pc);
  const [manualFor, setManualFor] = useState<string | null>(null);
  const desktop = pc.kind !== "laptop";
  return createPortal(
    <div className="scrim" ref={box} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet pe-sheet" role="dialog" aria-modal="true" aria-labelledby="pe-title">
        <div className="sheet-head">
          <span className="label">{pc.name}</span>
          <h2 id="pe-title" className="plain-h">{first ? "Are these your parts?" : "Your parts"}</h2>
          <p>Fix a name Rig got wrong, or add a part it can't see. Your names win over what Windows says.</p>
        </div>
        <ul className="pe-list" aria-label="Parts">
          {rows.map((r) => (
            <PartLine key={r.key} row={r} pc={pc} open={manualFor === r.key} onManual={() => setManualFor(manualFor === r.key ? null : r.key)}
              onName={(name) => save(withName(pc, r.key, name, r.added ? editKind(r.key, pc.edits?.[r.key]) : undefined))}
              cooler={r.key === "cooler" && desktop ? { kind: coolerKindOf(pc.picks?.cooler), pick: (k) => save({ edits: { ...pc.edits }, picks: { ...pc.picks, cooler: k } }) } : undefined}
              onOpenManual={(id) => { onClose(); openManual(id); }} />
          ))}
        </ul>
        <AddPart pc={pc} onAdd={(kind, name) => save(withName(pc, addedKey(kind, name, pc.edits), name, kind))} />
        <div className="sheet-foot">
          <button className="btn primary" type="button" autoFocus={first} onClick={onClose}>{first ? "Looks right" : "Done"}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** One part: what it is, its name in a field, and its manual. */
function PartLine({ row, pc, open, onManual, onName, cooler, onOpenManual }: {
  row: EditRow; pc: PC; open: boolean; onManual: () => void; onName: (name: string | null) => void;
  cooler?: { kind: "guess" | "air" | "liquid"; pick: (k: "air" | "liquid" | undefined) => void };
  onOpenManual: (id: string) => void;
}) {
  const [value, setValue] = useState(row.name);
  // A save from elsewhere (another device, Reset) shows here.
  useEffect(() => { setValue(row.name); }, [row.name]);
  const id = `pe-${row.key.replace(/[^a-z0-9]/gi, "-")}`;
  const commit = () => {
    const n = value.replace(/\s+/g, " ").trim();
    if (n === row.name) return;
    // The name shown already (Rig's, or the cooler picked elsewhere) typed again changes nothing; on a part the person named, it takes their name back.
    if (n === row.read && !row.edited) return;
    // Rig's own name again, or nothing, takes the person's name back.
    onName(!n || n === row.read ? null : n);
  };
  return (
    <li className={`pe-row${open ? " is-open" : ""}`}>
      <label className="pe-type" htmlFor={id}>{row.type}</label>
      <input className="input pe-name" id={id} value={value} maxLength={80} placeholder={row.read || "Not set"} onChange={(e) => setValue(e.target.value)} onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape" && value !== row.name) { e.preventDefault(); e.stopPropagation(); setValue(row.name); }
        }} />
      <span className="pe-acts">
        <button type="button" className="f-link" aria-expanded={open} aria-label={`Manual for ${row.name || row.type}`} onClick={onManual}>Manual</button>
        {row.edited && (
          <button type="button" className="f-link" aria-label={row.added ? `Remove ${row.name}` : `Reset ${row.type} to Rig's guess`} title={row.added ? undefined : "Back to Rig's guess"}
            onClick={() => { setValue(row.read); onName(null); }}>{row.added ? "Remove" : "Reset"}</button>
        )}
      </span>
      {cooler && (
        <div className="seg pe-cooler" role="group" aria-label="Cooler kind">
          {([["guess", "Rig's guess"], ["air", "Air"], ["liquid", "Liquid"]] as const).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={cooler.kind === k} onClick={() => cooler.pick(k === "guess" ? undefined : k)}>{label}</button>
          ))}
        </div>
      )}
      {open && <PartManual row={row} pc={pc} onOpen={onOpenManual} />}
    </li>
  );
}

/** A part's manual: the one Rig has, or a link or a PDF to add. */
function PartManual({ row, pc, onOpen }: { row: EditRow; pc: PC; onOpen: (id: string) => void }) {
  const { manuals, jobs, store } = useManuals();
  const part = manualPart(row.key);
  const job = jobs[part];
  const have = manuals?.find((m) => m.part === part);
  const [url, setUrl] = useState("");
  const name = row.name || row.read;
  const { maker, model } = makerAndModel(name, row.maker ?? pc.parts?.[row.key]?.maker);
  const target: ManualTarget | null = maker && model ? { part, kind: row.manual, maker: makerName(maker), model, source: row.added ? "added" : "detected" } : null;
  const id = `pe-url-${part.replace(/[^a-z0-9]/gi, "-")}`;
  if (!name) return <p className="pe-manual faint">Type the part's name first, with its maker, like Noctua NH-D15.</p>;
  if (!target) return <p className="pe-manual faint">Put the maker before the model, like Noctua NH-D15, so Rig knows whose site the manual is on.</p>;
  return (
    <div className="pe-manual">
      {have && !busy(job) && (
        <p className="pe-have"><span>{have.title}</span>{have.indexed && <button type="button" className="f-link" onClick={() => onOpen(have.id)}>Open</button>}</p>
      )}
      <form className="pe-link" onSubmit={(e) => { e.preventDefault(); const u = url.trim(); if (u) void store.addLink(target, u).then((why) => { if (!why) setUrl(""); }); }}>
        <label className="sr-only" htmlFor={id}>Link to the manual's PDF</label>
        <input className="input" id={id} type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={`Paste a link to the PDF on ${target.maker}'s site`} />
        <button className="btn sm" type="submit" disabled={!url.trim() || busy(job)}>Add link</button>
        <PickPdf className="btn ghost sm" onPick={(f) => void store.addFile(target, f)}>Pick a PDF</PickPdf>
      </form>
      {job && <p className={`pe-job${job.step === "error" ? " bad" : " faint"}`} role="status">{job.step === "notfound" ? "Rig couldn't find it." : jobText(job)}</p>}
    </div>
  );
}

/** Adds a part Rig can't see: its kind and its name. */
function AddPart({ pc, onAdd }: { pc: PC; onAdd: (kind: AddedKind, name: string) => void }) {
  // A laptop has no cooler, case or power supply to add.
  const kinds = addedKinds.filter((k) => pc.kind !== "laptop" || k.kind === "drive" || k.kind === "other");
  const [kind, setKind] = useState<AddedKind>(kinds[0].kind);
  const [name, setName] = useState("");
  const add = () => { const n = name.replace(/\s+/g, " ").trim(); if (!n) return; onAdd(kind, n); setName(""); };
  return (
    <form className="pe-add" aria-label="Add a part" onSubmit={(e) => { e.preventDefault(); add(); }}>
      <span className="label" id="pe-add-h">Add a part Rig missed</span>
      <div className="pe-add-row">
        <select className="input" aria-label="Kind of part" value={kind} onChange={(e) => setKind(e.target.value as AddedKind)}>
          {kinds.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
        </select>
        <input className="input" aria-label="Its name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Maker and model, like Noctua NH-D15" />
        <button className="btn sm" type="submit" disabled={!name.trim()}>Add</button>
      </div>
    </form>
  );
}

/** Set on this device once the person saw Your parts on its own for a PC, so it opens by itself only once. */
const askedKey = (pcId: string) => `rig.partsAsked.${pcId}`;
const wasAsked = (pcId: string) => { try { return localStorage.getItem(askedKey(pcId)) === "1"; } catch { return true; } };
const markAsked = (pcId: string) => { try { localStorage.setItem(askedKey(pcId), "1"); } catch { /* storage unavailable */ } };

/**
 * Rig's first open in the app: once the person has answered how Rig's AI runs (and which graphics card it is, where Rig
 * asks), Your parts opens by itself, once per PC on this device, so what Rig read can be fixed before anything is built on it.
 */
export function PartsAsk() {
  const { pc, client } = useApp();
  const { route } = useUI();
  const { state } = useAi();
  // Only on a first open: the AI question came up by itself this time.
  const [firstRun, setFirstRun] = useState(false);
  useEffect(() => { if (state.picker) setFirstRun(true); }, [state.picker]);
  const [closed, setClosed] = useState<string | null>(null);
  // Setting Rig up happens in the app on the PC; the website and the demo go straight to the PC.
  if (client.kind !== "desktop" || !firstRun || state.picker || closed === pc.id || wasAsked(pc.id) || !pc.parts || route === "web" || route === "signin") return null;
  // The graphics card question comes first, where Rig asks it (CardAsk).
  const gpu = pc.parts.gpu?.name;
  if (pc.board && gpu && !pc.picks?.gpu && canPick({ gpu, vendor: pc.gpuSubsys?.vendor, sub: pc.gpuSubsys?.id })) return null;
  return <PartsEditor first onClose={() => { markAsked(pc.id); setClosed(pc.id); }} />;
}

/** The button that opens Your parts, with the sheet. */
export function PartsButton({ className = "btn ghost sm", onOpen, children = "Edit parts" }: { className?: string; onOpen?: () => void; children?: string }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={btn} type="button" className={className} onClick={() => { onOpen?.(); setOpen(true); }}>{children}</button>
      {open && <PartsEditor onClose={() => { setOpen(false); requestAnimationFrame(() => btn.current?.focus({ preventScroll: true })); }} />}
    </>
  );
}
