// The bar over a part's sheet: one box that searches all of it, sheets and sensors included, and the two ways to take it
// away: copied as text, or saved as a picture.
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { CopyButton } from "../Copy";
import { useActions, useTempText } from "../../state";
import { found, type Entry } from "./facts";
import { Camera, Glass } from "./parts";
import { savePicture, type Picture } from "./picture";

export function FindBox({ q, onFind, placeholder }: { q: string; onFind: (q: string) => void; placeholder: string }) {
  return (
    <label className="ps-find"><Glass />
      <input className="input" type="search" placeholder={placeholder} aria-label={placeholder} value={q} onChange={(e) => onFind(e.target.value)}
        // Escape empties the box first: the page's own Escape leaves the part.
        onKeyDown={(e) => { if (e.key === "Escape" && q) { e.preventDefault(); e.stopPropagation(); onFind(""); } }} />
    </label>
  );
}

/** Saves what's on the page as a picture, and says where it went. */
export function PictureButton({ picture, file }: { picture: () => Picture; file: string }) {
  const { toast } = useActions();
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { toast(await savePicture(picture(), file) ? "Picture saved to Downloads" : "Couldn't make the picture. Copy all still works."); } finally { setBusy(false); }
  };
  return <button type="button" className="btn ghost" disabled={busy} onClick={() => void save()}><Camera /><span>Save picture</span></button>;
}

export function SheetBar({ q, onFind, values, copy, children }: { q: string; onFind: (q: string) => void; values: number; copy: string; children?: ReactNode }) {
  return (
    <div className="ps-bar">
      <FindBox q={q} onFind={onFind} placeholder={`Find any of ${values.toLocaleString("en-US")} values`} />
      <CopyButton className="btn ghost" label="Copy all" text={copy} />
      {children}
    </div>
  );
}

/** The words searched for, marked where they are. */
function Marked({ text, q }: { text: string; q: string }) {
  const words = q.trim().split(/\s+/).filter(Boolean).map((w) => (/^\d{4,}$/.test(w) ? w.split("").join(",?") : w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  if (!words.length) return <>{text}</>;
  return <>{text.split(new RegExp(`(${words.join("|")})`, "gi")).map((t, i) => (i % 2 ? <mark key={i}>{t}</mark> : <Fragment key={i}>{t}</Fragment>))}</>;
}

export function EntryRows({ entries, q }: { entries: readonly Entry[]; q: string }) {
  const inUnit = useTempText();
  return (
    <dl className="ps-rows">
      {entries.map((e) => (
        <div key={e.key} className={`ps-row${e.none ? " is-none" : ""}${e.text.length > 44 ? " is-long" : ""}`} title={e.what}>
          <dt><Marked text={e.label} q={q} /></dt><dd><Marked text={inUnit(e.text)} q={q} /></dd>
        </div>
      ))}
    </dl>
  );
}

/** At most this many are drawn: past it the search is too wide to read, and the count says so. */
const SHOWN = 150;
/** What the box found, in place of the cards: one list, grouped by where each value lives. */
export function FindResults({ entries, q, onAsk }: { entries: readonly Entry[]; q: string; onAsk: () => void }) {
  const hits = useMemo(() => found(entries, q), [entries, q]);
  const groups = useMemo(() => {
    const by = new Map<string, Entry[]>();
    for (const e of hits.slice(0, SHOWN)) by.set(e.where, [...(by.get(e.where) ?? []), e]);
    return [...by];
  }, [hits]);
  return (
    <section className="ps-card ps-found" aria-label="Found">
      <p className="ps-sub" role="status">{hits.length ? `${hits.length.toLocaleString("en-US")} ${hits.length === 1 ? "value" : "values"} with "${q.trim()}"${hits.length > SHOWN ? `, the first ${SHOWN} here` : ""}` : `Nothing called "${q.trim()}" here`}</p>
      {!hits.length && <button type="button" className="btn sm" onClick={onAsk}>Ask Rig about it</button>}
      {groups.map(([where, es]) => <Fragment key={where}><h2 className="ps-where">{where}</h2><EntryRows entries={es} q={q} /></Fragment>)}
    </section>
  );
}
