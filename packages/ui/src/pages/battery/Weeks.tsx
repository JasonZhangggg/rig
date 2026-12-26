// What a full charge held, week by week, against new: from Windows' battery report. Point at a week, or use the arrow keys.
import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { isTable } from "@rig/core";
import { useFact } from "../../components/sheet";
import { dateText } from "../../dateText";
import { Piece } from "../plainRows";
import { inWh } from "./BatteryBody";

/** Fewer say nothing of how it's going. */
const ENOUGH = 4;
const day = (iso: string, options: Intl.DateTimeFormatOptions) => dateText(Date.parse(`${iso}T12:00:00`), options);

export function Weeks() {
  const table = useFact("battery.history").value, design = inWh(useFact("battery.design").value);
  const [at, setAt] = useState<number | null>(null);
  if (!isTable(table)) return null;
  const weeks = table.rows.flatMap(([from, held, cycles]) => { const wh = inWh(held); return wh ? [{ from: String(from), wh, cycles }] : []; }).reverse();
  if (weeks.length < ENOUGH) return null;
  const n = weeks.length - 1, i = at ?? n, w = weeks[i], top = Math.max(design ?? 0, ...weeks.map((x) => x.wh));
  // From three quarters of new, or lower where it went lower, so a few percent of wear doesn't look like a cliff.
  const low = Math.min(top * 0.75, Math.min(...weeks.map((x) => x.wh)) * 0.96), x = (k: number) => (k / n) * 100, y = (wh: number) => 100 - ((wh - low) / (top - low)) * 100;
  const go = (k: number) => setAt(Math.max(0, Math.min(n, k)));
  const point = (e: PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(); if (r.width) go(Math.round(((e.clientX - r.left) / r.width) * n)); };
  const key = (e: KeyboardEvent) => { const to = e.key === "ArrowLeft" ? i - 1 : e.key === "ArrowRight" ? i + 1 : e.key === "Home" ? 0 : e.key === "End" ? n : null; if (to === null) return; e.preventDefault(); go(to); };
  const when = i === n ? "Now" : day(w.from, { month: "short", day: "numeric" }), charges = typeof w.cycles === "number" ? `, ${w.cycles} charges` : "";
  return (
    <Piece title={`Since ${day(weeks[0].from, { month: "long" })}`} end={<b className="weeks-now">{w.wh.toFixed(1)}<small>Wh</small></b>}>
      <div className="weeks" role="slider" tabIndex={0} aria-label="Week" aria-valuemin={0} aria-valuemax={n} aria-valuenow={i} aria-valuetext={`${when}, held ${w.wh.toFixed(1)} Wh${charges}`}
        onPointerMove={(e) => { if (e.pointerType === "mouse" || e.buttons) point(e); }} onPointerDown={point} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} onKeyDown={key}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="weeks-new" d="M0 0H100" /><path className="heat-grid" d="M0 100H100" />
          <path className="weeks-line" d={`M${weeks.map((k, j) => `${x(j).toFixed(2)} ${y(k.wh).toFixed(2)}`).join("L")}`} />
        </svg>
        <b className="heat-now" style={{ transform: `translate(${x(i).toFixed(2)}%, ${y(w.wh).toFixed(2)}%)` }} />
        <span className="weeks-top">{top.toFixed(1)} Wh{design && design >= top ? " new" : ""}</span><span className="weeks-low">{low.toFixed(1)} Wh</span>
      </div>
      <p className="lp-ends"><span>{day(weeks[0].from, { month: "short", day: "numeric" })}</span><span>{when}{charges}</span></p>
    </Piece>
  );
}
