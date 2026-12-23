import { useEffect, useRef, useState } from "react";
import type { HelperStep, StepProgress } from "@rig/core";
import { useActions, useAppSelector } from "../../state";
import { showAboveDock } from "./Settle";

const size = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1024 ** 3).toFixed(2)} GB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`);

export const isDownload = (step: HelperStep) => step.kind === "native" && step.op.name === "download";

/** In place of the card's buttons while Rig downloads a file: how far it is, and Cancel, which keeps nothing. */
export function DownloadProgress() {
  const { client } = useActions();
  const pcId = useAppSelector((s) => s.pc.id, Object.is);
  const [p, setP] = useState<StepProgress | null>(null);
  const [stopping, setStopping] = useState(false);
  const asked = useRef(false);
  const row = useRef<HTMLDivElement>(null);
  // Taller than the buttons it takes the place of: the bar comes up into view, not behind Ask's message box.
  useEffect(() => {
    showAboveDock(row.current);
    // The button that started it is gone, so the keyboard waits here: Tab goes to Cancel.
    if (!document.activeElement || document.activeElement === document.body) row.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    let live = true;
    const tick = async () => {
      while (live) {
        // Asked again each time until it stops: a press before the download had begun isn't lost.
        if (asked.current) await client.cancelStep?.(pcId).catch(() => {});
        const now = await client.stepProgress?.(pcId).catch(() => null) ?? null;
        if (live && now) setP(now);
        await new Promise((r) => setTimeout(r, 500));
      }
    };
    void tick();
    return () => { live = false; };
  }, [client, pcId]);
  const pct = p ? Math.floor((p.done / p.total) * 100) : null;
  const all = !!p && p.done >= p.total;
  return (
    <div className="dl-now" ref={row} tabIndex={-1} role="group" aria-label="Downloading">
      <p className="dl-words" role="status">{stopping ? "Cancelling…" : all ? "Checking the file…" : p ? "Downloading" : "Starting the download…"}</p>
      {p && !all && !stopping && <span className="dl-size num">{size(p.done)} of {size(p.total)}</span>}
      <div className="dl-bar" role="progressbar" aria-label="Download" aria-valuemin={0} aria-valuemax={100} {...(pct != null ? { "aria-valuenow": pct } : {})}><i style={{ width: `${pct ?? 0}%` }} /></div>
      {client.cancelStep && <button type="button" className="btn ghost sm dl-stop" disabled={stopping || all} onClick={() => { asked.current = true; setStopping(true); void client.cancelStep?.(pcId).catch(() => {}); }}>Cancel</button>}
    </div>
  );
}
