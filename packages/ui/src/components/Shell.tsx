import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { askTitle, type Route } from "@rig/core";
import { useActions, useUI, useUpdates } from "../state";
import { updateWhat } from "../pages/settings/UpdatesSection";
import { undoDoneKey } from "../pages/overview/done";
import { DiffTable } from "./common";
import { useLeave, useModal } from "./modal";

/** Every page, for the sidebar and Ctrl K. One that is a view of another page (see homeOf) is listed by Ctrl K alone. */
export const navItems: [Route, string, string][] = [
  ["overview", "Home", "M3 10.5 10 4l7 6.5V17H3z"],
  ["performance", "Performance", "M3 10h3l2-5 4 10 2-5h3"],
  ["pc", "My PC", "M6 3h8v14H6zM9 6h2M9 14h2"],
  ["chat", "Ask", "M4 5h12v8H9l-4 3v-3H4z"],
  ["changes", "Changes", "M4 10a6 6 0 1 0 2-4.5M4 4v3h3M10 7v3l2 2"],
  ["tune", "Tune", "M4 6h7M15 6h1M4 14h1M9 14h7M13 4v4M7 12v4"],
  ["windows", "Windows", "M4 4h5v5H4zM11 4h5v5h-5zM4 11h5v5H4zM11 11h5v5h-5z"],
  ["upgrades", "Upgrades", "M10 16V5M5.5 9.5 10 5l4.5 4.5"],
  ["manuals", "Manuals and drivers", "M5 16.5v-11A1.5 1.5 0 0 1 6.5 4H15v11H6.5A1.5 1.5 0 0 0 5 16.5 1.5 1.5 0 0 0 6.5 18H15"],
  ["safety", "Safety", "M10 3 4.5 5v4.5c0 3.6 2.3 6.4 5.5 7.5 3.2-1.1 5.5-3.9 5.5-7.5V5zM7.5 10l2 2 3.5-4"],
  ["devices", "Devices", "M3 4h14v9H3zM7 17h6M10 13v4"],
  ["sleep", "Sleep and wake", "M14.5 12.5A6 6 0 0 1 7.5 5.5a6 6 0 1 0 7 7Z"],
  ["apps", "Apps and setup", "M4 4h5v5H4zM11 4h5v5h-5zM4 11h5v5H4zM13.5 11v5M11 13.5h5"],
  ["test", "Test my PC", "M3 15a7 7 0 1 1 14 0M10 15l3.5-4.5M6 15h.01M14 15h.01"],
  ["games", "Games", "M4 8h12v6H4zM7 10v2M6 11h2M13 11h.01M15 11h.01"],
  ["logs", "Whole PC over time", "M5 3h7l3 3v11H5zM12 3v3h3M8 10h4M8 13h4"],
  ["events", "Problems", "M10 3 2 17h16zM10 8v4M10 14.5v.01"],
  ["running", "Apps running now", "M4 4h5v5H4zM11.5 6.5h5M4 11h5v5H4zM11.5 13.5h5"],
  ["recorded", "Recordings", "M10 4a6 6 0 1 0 .01 0zM10 8a2 2 0 1 0 .01 0z"],
  ["settings", "Settings", "M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4"],
];

/** My laptop's icon in the sidebar: a laptop drawn like the tower beside it, a screen over a base. */
const LAPTOP_ICON = "M4.5 5h11v8h-11zM2.5 15.5h15";

/** A page's icon in the sidebar: My PC shows a laptop on a laptop. */
export const navIcon = (r: Route, word: string) => (r === "pc" && word === "laptop" ? LAPTOP_ICON : navItems.find(([id]) => id === r)?.[2] ?? "");

/** A page's name as the sidebar, the phone's top bar and Ctrl K show it: My PC is My laptop on a laptop. */
export const navLabel = (r: Route, word: string) => (r === "pc" ? `My ${word}` : r === "web" ? "Your PCs" : navItems.find(([id]) => id === r)?.[1] ?? r);

/** The page each of the others is a view of: what moves is Performance's, what the PC has is My PC's, how Windows is set up is Windows', and what makes it faster is Tune's. */
const HOME: Partial<Record<Route, Route>> = {
  running: "performance", logs: "performance", history: "performance", recorded: "performance", games: "performance",
  upgrades: "pc", manuals: "pc", devices: "pc", safety: "windows", sleep: "windows", apps: "windows", test: "tune",
};
export const homeOf = (r: Route): Route => HOME[r] ?? r;

/** Shows exactly what will change, before anything does. */
export function ReviewSheet() {
  const { set, confirmReview } = useActions();
  const ui = useUI();
  const r = ui.review;
  useEffect(() => {
    if (!r) return;
    // Escape that something open over the sheet already used, like Ctrl K search, leaves the sheet open.
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || r.busy || ui.palette) return;
      e.preventDefault();
      set({ review: null });
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [r, set, ui.palette]);
  const box = useRef<HTMLDivElement>(null);
  useModal(box, !!r);
  if (!r) return null;
  return (
    <div className="scrim" ref={box} onClick={(e) => { if (e.target === e.currentTarget && !r.busy) set({ review: null }); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <div className="sheet-head">
          <h2 id="sheet-title" className="plain-h">{askTitle(r.title)}?</h2>
          <p className="muted">{r.body}</p>
        </div>
        <div className="diff-wrap"><DiffTable rows={r.rows} /></div>
        {r.error && <div className="callout warn" role="alert">{r.error}</div>}
        <div className="sheet-foot">
          <button className="btn ghost" type="button" aria-disabled={r.busy} onClick={() => { if (!r.busy) set({ review: null }); }} autoFocus>Cancel</button>
          <button className="btn primary" type="button" aria-disabled={r.busy} onClick={() => { if (!r.busy) confirmReview(); }}>{r.busy ? "Applying…" : r.cta}</button>
        </div>
      </div>
    </div>
  );
}

/**
 * Counts `ms` down for the toast `id`, then calls `done`. It holds while the pointer is over the card, while focus is
 * inside it or while the window is hidden, and goes on with the time that was left, so Undo never goes mid-read.
 * Says whether it's holding, so the line under the toast can hold too.
 */
function useCountdown(card: RefObject<HTMLElement | null>, id: number | undefined, ms: number | undefined, done: () => void) {
  const [held, setHeld] = useState(false);
  const end = useRef(done);
  end.current = done;
  useEffect(() => {
    const el = card.current;
    if (!el || !ms) return;
    let left = ms, since = 0, timer = 0, over = false, inside = el.contains(document.activeElement);
    const check = () => {
      const hold = over || inside || document.hidden;
      if (hold && since) { left -= Date.now() - since; since = 0; clearTimeout(timer); }
      else if (!hold && !since) { since = Date.now(); timer = window.setTimeout(() => end.current(), left); }
      setHeld(hold);
    };
    const enter = () => { over = true; check(); };
    const exit = () => { over = false; check(); };
    const focusIn = () => { inside = true; check(); };
    const focusOut = (e: FocusEvent) => { inside = el.contains(e.relatedTarget as Node | null); check(); };
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerleave", exit);
    el.addEventListener("focusin", focusIn);
    el.addEventListener("focusout", focusOut);
    document.addEventListener("visibilitychange", check);
    check();
    return () => {
      clearTimeout(timer);
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointerleave", exit);
      el.removeEventListener("focusin", focusIn);
      el.removeEventListener("focusout", focusOut);
      document.removeEventListener("visibilitychange", check);
    };
  }, [card, id, ms]);
  return held;
}

export function Toast() {
  const { set, toggleChange } = useActions();
  const ui = useUI();
  const t = ui.toast;
  const card = useRef<HTMLDivElement>(null);
  useLeave(card);
  const held = useCountdown(card, t?.id, t?.ms, () => set({ toast: null }));
  return (
    <div className="toast-region" role="status">
      {t && (
        <div key={t.id} ref={card} className={`toast${t.error ? " is-error" : ""}`} role={t.error ? "alert" : undefined}
          data-held={t.ms && held ? "" : undefined} style={t.ms ? { "--toast-ms": `${t.ms}ms` } as CSSProperties : undefined}>
          {t.ms && <span className="toast-time" aria-hidden="true" />}
          <span>{t.msg}</span>
          {t.error && <button className="btn sm" type="button" onClick={() => set({ toast: null })}>Dismiss</button>}
          {t.undo && <button className="btn sm" type="button" onClick={() => { const id = t.undo!; set({ toast: null }); if (!undoDoneKey(id)) void toggleChange(id); }}>Undo</button>}
        </div>
      )}
    </div>
  );
}

/**
 * A small card in the corner when a new version of Rig is ready. It never blocks the app: Not now hides it
 * until Rig restarts or a newer version comes out, and Settings, Updates always has the same button.
 */
export function UpdateNotice() {
  const { host } = useActions();
  const s = useUpdates(host);
  const [hidden, setHidden] = useState<string | null>(null);
  const card = useRef<HTMLElement>(null);
  useLeave(card);
  const version = s.kind === "ready" || s.kind === "installing" ? s.version : s.kind === "failed" && s.step === "install" ? s.version ?? null : null;
  if (!host.updates || !version || (hidden === version && s.kind !== "installing")) return null;
  const u = host.updates;
  return (
    <section ref={card} className="update-notice" aria-labelledby="update-notice-h">
      <div className="update-notice-text">
        <b id="update-notice-h">{s.kind === "installing" ? `Updating to Rig ${version}…` : s.kind === "failed" ? `Rig ${version} didn't install` : `Rig ${version} is ready`}</b>
        <p>{s.kind === "installing" ? "Rig closes and opens again on its own when it's done." : s.kind === "failed" ? "Rig stays on this version for now. Try again in a moment." : updateWhat}</p>
      </div>
      {s.kind !== "installing" && (
        <div className="update-notice-actions">
          <button className="btn ghost sm" type="button" onClick={() => setHidden(version)}>Not now</button>
          <button className="btn sm primary" type="button" onClick={() => void u.install()}>{s.kind === "failed" ? "Try again" : "Update"}</button>
        </div>
      )}
    </section>
  );
}
