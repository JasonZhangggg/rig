// One fan against the heat it answers: every reading as a dot, its usual line, and where it is now. Drag along it, or use
// the arrow keys, and the fan over it turns as it would there. Only the heat it was seen at can be picked.
import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { FanHeat, FanStep } from "@rig/core";
import { useTemp, useTempUnit } from "../../state";

const pct = (n: number) => `${n.toFixed(2)}%`;
/** Marks on the heat line, in °C, at round numbers of the person's own unit. */
const ticks = (from: number, to: number, f: boolean) => { const own = (c: number) => (f ? c * 1.8 + 32 : c), step = f ? 20 : 10, out: number[] = []; for (let v = Math.ceil(own(from) / step) * step; v <= own(to); v += step) out.push(f ? (v - 32) / 1.8 : v); return out; };
const STEP: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 5, PageDown: -5 };

export function HeatChart({ heat, name, now, at, says, onAt }: { heat: FanHeat; name: string; /** Its heat and speed this second, inside what's drawn or not. */ now?: FanStep; at: number | null; /** What the picked heat gives, for a screen reader. */ says: string; onAt: (temp: number | null) => void }) {
  const temp = useTemp(), f = useTempUnit() === "f";
  const box = useRef<HTMLDivElement>(null);
  const { line, dots, game } = heat, lo = line[0].temp, hi = line[line.length - 1].temp;
  const x0 = Math.min(30, Math.floor(lo / 10) * 10), x1 = Math.max(90, Math.ceil(hi / 10) * 10);
  // By its setting where the board gives one. Otherwise by its speed.
  const byDuty = line.every((s) => s.duty !== undefined), top = byDuty ? 100 : Math.ceil(heat.most / 500) * 500;
  const x = (t: number) => ((t - x0) / (x1 - x0)) * 100, y = (s: FanStep) => 100 - ((byDuty ? s.duty ?? 0 : s.rpm) / top) * 100;
  const drawn = useMemo(() => ({
    dots: dots.map((s) => `M${x(s.temp).toFixed(2)} ${y(s).toFixed(2)}h.01`).join(""), line: `M${line.map((s) => `${x(s.temp).toFixed(2)} ${y(s).toFixed(2)}`).join("L")}`,
  }), [heat]); // eslint-disable-line react-hooks/exhaustive-deps
  const to = (t: number) => onAt(Math.max(lo, Math.min(hi, t)));
  const point = (e: PointerEvent) => { const r = box.current!.getBoundingClientRect(); if (r.width) to(x0 + ((e.clientX - r.left) / r.width) * (x1 - x0)); };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape" && at !== null) { e.preventDefault(); onAt(null); return; }
    const by = STEP[e.key];
    if (!by || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    to(Math.round(at ?? now?.temp ?? lo) + by);
  };
  const shown = at ?? Math.max(lo, Math.min(hi, now?.temp ?? lo));
  return (
    <div className={`heat-chart${at === null ? "" : " is-held"}`}>
      <div className="heat-y" aria-hidden="true">{[1, 0.75, 0.5, 0.25, 0].map((v) => <span key={v}>{byDuty ? `${v * 100}${v === 1 ? "%" : ""}` : (v * top).toLocaleString("en-US")}</span>)}</div>
      <div ref={box} className="heat-plot" role="slider" tabIndex={0} aria-label={`Heat to try on ${name}`} aria-valuemin={Math.round(lo)} aria-valuemax={Math.round(hi)} aria-valuenow={Math.round(shown)} aria-valuetext={says}
        onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture?.(e.pointerId); point(e); }} onPointerMove={(e) => { if (at !== null && e.buttons) point(e); }}
        onPointerUp={() => onAt(null)} onPointerCancel={() => onAt(null)} onBlur={() => onAt(null)} onKeyDown={key}>
        {game && <i className="heat-game" style={{ left: pct(x(game.low - 0.5)), width: pct(x(game.high + 0.5) - x(game.low - 0.5)) }}><span>Games</span></i>}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path className="heat-grid" d="M0 0H100M0 25H100M0 50H100M0 75H100M0 100H100" /><path className="heat-dots" d={drawn.dots} /><path className="heat-line" d={drawn.line} /></svg>
        {now && now.temp >= x0 && now.temp <= x1 && <b className="heat-now" style={{ transform: `translate(${pct(x(now.temp))}, ${pct(Math.max(0, y(now)))})` }} />}
        {at !== null && <b className="heat-at" style={{ transform: `translateX(${pct(x(at))})` }} />}
      </div>
      <div className="heat-x" aria-hidden="true">{ticks(x0, x1, f).map((t, i) => <span key={t} className={x(t) > 98 ? "is-end" : undefined} style={{ left: pct(x(t)) }}>{i ? temp(t).replace(/[CF]$/, "") : temp(t)}</span>)}</div>
    </div>
  );
}
