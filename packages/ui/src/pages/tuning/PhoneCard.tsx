// What to type, to take along on a phone: Windows is closed while it's typed. Black on white in both themes, so a photo of
// the screen reads well, and always the values that are on the page now.
import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import type { AdviceChange, Typed } from "@rig/core";
import { CopyButton } from "../../components/Copy";
import { useModal } from "../../components/modal";

/** The values under the menu each is in, in the order they're typed. */
export function byMenu(typed: readonly Typed[]): { path: string[]; lines: Typed[] }[] {
  const out: { where: string; lines: Typed[] }[] = [];
  for (const t of typed) { const where = t.where ?? out[out.length - 1]?.where ?? "", was = out.find((g) => g.where === where); if (was) was.lines.push(t); else out.push({ where, lines: [t] }); }
  // A menu where nothing changes is only worth a line when it's the one place there is.
  const changed = out.filter((g) => g.lines.some((l) => l.on));
  return (changed.length ? changed : out).map((g) => ({ path: g.where.split(/ > |, /).filter(Boolean), lines: g.lines }));
}
/** The way back when the PC won't start: only a setting in the BIOS can need it, and then there's no page to read. */
const stuck = (a: Pick<AdviceChange, "undo" | "risk">) => (a.risk === "files" || a.risk === "crash" ? a.undo.slice(1).map((u) => u.replace(/^Black screen\? /, "")) : []);
const SAVE = "Save, then restart.";

export function asText(a: Pick<AdviceChange, "title" | "undo" | "risk">, typed: readonly Typed[], bios: boolean): string {
  const lines = byMenu(typed).flatMap((g) => [...(g.path.length ? [g.path.join(" > ")] : []), ...g.lines.map((t) => `${t.what}: ${t.to}${t.on ? "" : " (same)"}`)]);
  return [a.title, ...lines, ...(bios ? ["Leave the rest alone.", SAVE] : []), ...(bios && stuck(a).length ? ["", "Black screen?", ...stuck(a)] : [])].join("\n");
}

export function PhoneCard({ a, typed, bios, onClose }: { a: Pick<AdviceChange, "title" | "undo" | "risk">; typed: readonly Typed[]; bios: boolean; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null), sheet = useRef<HTMLDivElement>(null), id = useId(), help = stuck(a);
  useModal(box, true);
  useEffect(() => { sheet.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); onClose(); } };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return createPortal(
    <div className="scrim tu-phone-scrim" ref={box} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={sheet} tabIndex={-1} className="tu-phone" role="dialog" aria-modal="true" aria-labelledby={id}>
        <div className="tu-paper">
          <header><h2 id={id}>{a.title}</h2><span>{bios ? "In the BIOS" : "In Windows"}</span></header>
          {byMenu(typed).map((g, k) => (
            <section key={k}>
              {g.path.length > 0 && <ol className="tu-path" aria-label="Where it is">{g.path.map((m) => <li key={m}>{m}</li>)}</ol>}
              <ul>{g.lines.map((t) => <li key={t.what}><label className={t.on ? "is-on" : undefined}><input type="checkbox" /><span>{t.what}{!t.on && <em> same</em>}</span><b>{t.to}</b></label></li>)}</ul>
            </section>
          ))}
          {bios && <p>Leave the rest alone. {SAVE}</p>}
          {bios && help.length > 0 && <div className="tu-stuck"><b>Black screen?</b><ol>{help.map((u) => <li key={u}>{u}</li>)}</ol></div>}
        </div>
        <div className="tu-phone-acts">
          <b>Take a photo of this</b>
          <CopyButton className="btn" text={asText(a, typed, bios)} />
          <button type="button" className="btn ghost" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
