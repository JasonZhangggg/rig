// What works on a whole part: one box that searches all of it, sheets and sensors included, and the two ways to take it
// away, copied as text or saved as a picture. They sit at the right end of the row of tabs (Tools.tsx).
import { Fragment, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { CopyButton } from "../Copy";
import { useActions, useTempText } from "../../state";
import { found, type Entry } from "./facts";
import { Camera, Glass } from "./parts";
import { savePicture, type Picture } from "./picture";
import { Tools } from "./Tools";
import { Words } from "./Words";

/** A box that narrows a table on the page. */
export function FilterBox({ q, onFind, placeholder }: { q: string; onFind: (q: string) => void; placeholder: string }) {
  return (
    <label className="ps-find"><Glass />
      <input className="input" type="search" placeholder={placeholder} aria-label={placeholder} value={q} onChange={(e) => onFind(e.target.value)}
        // Escape empties the box first: the page's own Escape leaves the part.
        onKeyDown={(e) => { if (e.key === "Escape" && q) { e.preventDefault(); e.stopPropagation(); onFind(""); } }} />
    </label>
  );
}

/** At most this many are listed: past it the search is too wide to read, and the count says so. */
const SHOWN = 60;
/** The box, with what it found under it. Picking one opens where that value lives; the page behind stays as it was. */
export function FindBox({ entries, placeholder, onPick, onAsk }: { entries: readonly Entry[]; placeholder: string; onPick: (e: Entry) => void; onAsk: (q: string) => void }) {
  const inUnit = useTempText();
  const [q, setQ] = useState(""), [open, setOpen] = useState(false), [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null), id = useId();
  const hits = useMemo(() => found(entries, q), [entries, q]), shown = hits.slice(0, SHOWN);
  const on = open && q.trim() !== "", now = Math.min(at, shown.length - 1);
  useEffect(() => {
    if (!on) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [on]);
  useEffect(() => { if (on) list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" }); }, [on, now]);
  const pick = (e: Entry) => { setOpen(false); setQ(""); onPick(e); };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape" && q) { e.preventDefault(); e.stopPropagation(); setQ(""); return; }
    if (!on || !shown.length) return;
    const to = e.key === "ArrowDown" ? (now + 1) % shown.length : e.key === "ArrowUp" ? (now - 1 + shown.length) % shown.length : -1;
    if (to >= 0) { e.preventDefault(); setAt(to); } else if (e.key === "Enter") { e.preventDefault(); pick(shown[now]); }
  };
  return (
    <div ref={box} className="ps-find" onBlur={(e) => { if (!box.current?.contains(e.relatedTarget) && e.relatedTarget) setOpen(false); }}>
      <Glass />
      <input className="input" type="search" role="combobox" placeholder={placeholder} aria-label={placeholder} aria-expanded={on} aria-controls={id} aria-autocomplete="list" aria-activedescendant={on && shown.length ? `${id}-${now}` : undefined}
        autoComplete="off" spellCheck={false} value={q} onChange={(e) => { setQ(e.target.value); setAt(0); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={key} />
      {on && (
        <div className="ps-hits">
          <p role="status">{hits.length ? `${hits.length.toLocaleString("en-US")} found${hits.length > SHOWN ? `, first ${SHOWN} here` : ""}` : `Nothing called "${q.trim()}"`}</p>
          {shown.length ? (
            <div ref={list} id={id} role="listbox" aria-label="Found">
              {shown.map((e, i) => (
                <button key={e.key} id={`${id}-${i}`} type="button" role="option" aria-selected={i === now} tabIndex={-1} className={e.none ? "is-none" : undefined} onPointerMove={() => setAt(i)} onClick={() => pick(e)}>
                  <span><b><Marked text={e.label} q={q} /></b><small>{e.where}</small></span><em><Marked text={inUnit(e.text)} q={q} /></em>
                </button>
              ))}
            </div>
          ) : <button type="button" className="btn ghost sm" onClick={() => { setOpen(false); onAsk(q.trim()); }}>Ask Rig about it</button>}
        </div>
      )}
    </div>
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

export function SheetBar({ entries, values, onPick, onAsk, copy, children }: { entries: readonly Entry[]; values: number; onPick: (e: Entry) => void; onAsk: (q: string) => void; copy: string; children?: ReactNode }) {
  return (
    <Tools>
      <FindBox entries={entries} placeholder={`Find any of ${values.toLocaleString("en-US")} values`} onPick={onPick} onAsk={onAsk} />
      <CopyButton className="btn ghost" label="Copy all" text={copy} />
      {children}
    </Tools>
  );
}

/** The words searched for, marked where they are. */
function Marked({ text, q }: { text: string; q: string }) {
  const words = q.trim().split(/\s+/).filter(Boolean).map((w) => (/^\d{4,}$/.test(w) ? w.split("").join(",?") : w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  if (!words.length) return <Words text={text} />;
  const at = new RegExp(`(${words.join("|")})`, "gi");
  return <Words text={text} draw={(s) => s.split(at).map((t, i) => (i % 2 ? <mark key={i}>{t}</mark> : <Fragment key={i}>{t}</Fragment>))} />;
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
