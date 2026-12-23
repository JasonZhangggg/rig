// The Storage page's sheet: the app's DetailSheet, whose contents live on while a change runs in them. Moving a big folder
// or optimizing a hard drive can take an hour, so the sheet can be closed meanwhile: its row on the page says it's still
// going, and opening it again shows how far it is, or what came of it with its Undo.

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { reducedMotion } from "../../appearance";
import { DetailSheet } from "../../components/DetailSheet";

const Running = createContext<<T>(work: () => Promise<T>) => Promise<T>>((work) => work());
/** Runs a change from inside a sheet, so the sheet's contents stay until it ends, closed or not. */
export const useRunning = () => useContext(Running);

/** What a sheet that was closed is up to: still at it, or done with a result nobody has seen. */
export type SheetWork = "running" | "done" | null;

export function StaySheet({ open, title, line, onClose, onWork, children }: {
  open: boolean; title: string; line?: ReactNode; onClose: () => void; onWork?: (work: SheetWork) => void; children: ReactNode;
}) {
  // The contents are drawn into a box of their own, which the sheet shows while it's open and lets go of when it closes.
  const [box] = useState(() => { const d = document.createElement("div"); d.className = "st-stay"; return d; });
  const [running, setRunning] = useState(0);
  const [unseen, setUnseen] = useState(false);
  const isOpen = useRef(open);
  useLayoutEffect(() => { isOpen.current = open; if (open) setUnseen(false); }, [open]);
  const run = useCallback(async <T,>(work: () => Promise<T>) => {
    setRunning((n) => n + 1);
    try { return await work(); } finally { setRunning((n) => n - 1); if (!isOpen.current) setUnseen(true); }
  }, []);
  const work: SheetWork = running > 0 ? "running" : unseen ? "done" : null;
  const tell = useRef(onWork);
  tell.current = onWork;
  useEffect(() => { tell.current?.(work); }, [work]);
  // Keys pressed in the contents reach the sheet by the page, not by React, which knows the contents as this component's.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); close.current(); } };
    box.addEventListener("keydown", esc);
    return () => box.removeEventListener("keydown", esc);
  }, [box]);
  return (
    <>
      {(open || work) && <Running.Provider value={run}>{createPortal(children, box)}</Running.Provider>}
      {open && <DetailSheet title={title} line={line} onClose={onClose}><Slot box={box} /></DetailSheet>}
    </>
  );
}

/** Where the contents show. They're left in it when it goes, so the sheet still has them as it slides out. */
function Slot({ box }: { box: HTMLElement }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { ref.current!.appendChild(box); }, [box]);
  return <div ref={ref} />;
}

/** A card in a sheet, brought into view as it opens and again as it changes (`at`): what it would do, then how it went. */
export function Shown({ at, children }: { at: unknown; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView?.({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" }); }, [at]);
  return <div ref={ref} className="st-shown">{children}</div>;
}
