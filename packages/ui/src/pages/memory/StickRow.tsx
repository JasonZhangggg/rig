// The memory as it's fitted: every slot in the board's order with its stick seen from the side, and its chips lit for the
// memory in use, shared between the sticks by their size. A free slot is dashed.
import { memo } from "react";
import { formatTemp, type MemorySlot } from "@rig/core";
import { useTempUnit } from "../../state";

const gb = (mb: number) => `${mb >= 1024 ? Number((mb / 1024).toFixed(1)) : mb} ${mb >= 1024 ? "GB" : "MB"}`;

/** `use`: how much of all of it is in use, 0 to 1. */
export function StickRow({ slots, use, ddr5, picked, onPick }: { slots: MemorySlot[]; use?: number; ddr5: boolean; /** The place of the slot that's picked. */ picked?: number; onPick: (at: number, free: boolean) => void }) {
  const unit = useTempUnit(), many = slots.length > 8;
  return (
    <div className="mem-slots" role="group" aria-label="Memory slots" data-n={many ? "many" : slots.length > 4 ? 4 : slots.length}>
      {slots.map((s, i) => {
        const name = s.name || `Slot ${i + 1}`, heat = s.temp !== undefined ? formatTemp(s.temp, unit) : undefined, what = [s.mb && gb(s.mb), s.maker].filter(Boolean).join(" ") || "A stick";
        return (
          <button key={`${s.name}-${i}`} type="button" aria-pressed={picked === i} aria-label={s.free ? `${name}, free` : [name, what, heat].filter(Boolean).join(", ")} title={many ? `${name}, ${s.free ? "free" : what}` : undefined} onClick={() => onPick(i, !!s.free)}>
            <Stick free={!!s.free} short={!!s.short} ddr5={ddr5} chips={s.front ?? 8} lit={s.free || use === undefined ? 0 : Math.round(use * (s.front ?? 8))} />
            {!many && <span><b>{name}</b> {s.free ? "Free" : what}{heat && <em>{heat}</em>}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** One stick, in half millimetres: 133 mm wide, a laptop's 68. The gold edge has its notch where DDR4 and DDR5 keep theirs. */
const Stick = memo(function Stick({ free, short, ddr5, chips, lit }: { free: boolean; short: boolean; ddr5: boolean; chips: number; lit: number }) {
  const w = short ? 136 : 266, h = 60, gap = chips > 8 ? 4 : 7, room = (w - 20 - 12) / chips, wide = Math.min(26, room - gap), foot = h - 4, notch = ddr5 ? 0.5 : short ? 0.42 : 0.53, pins = Math.floor((w - 8) / 5);
  if (free) return <svg className="mem-stick" data-short={short || undefined} viewBox={`-4 0 ${w + 8} ${h + 8}`} aria-hidden="true"><rect className="mem-free" x="1" y="2" width={w - 2} height={h - 3} rx="3" /><path className="mem-slot" d={`M-4 ${h}H${w + 4}V${h + 8}H-4Z`} /></svg>;
  return (
    <svg className="mem-stick" data-short={short || undefined} viewBox={`-4 0 ${w + 8} ${h + 8}`} aria-hidden="true">
      <path className="mem-board" d={`M3 0H${w - 3}a3 3 0 0 1 3 3V${h}H0V3a3 3 0 0 1 3-3Z`} />
      {Array.from({ length: chips }, (_, i) => <rect key={i} className={i < lit ? "mem-chip is-lit" : "mem-chip"} x={10 + i * room + (i >= chips / 2 ? 12 : 0) + (room - wide) / 2} y="14" width={wide} height="26" rx="1.5" />)}
      {/* The chip that says what the stick is, and on DDR5 the one that makes its voltages. */}
      <rect className="mem-spd" x={w / 2 - 3.5} y={ddr5 ? 12 : 20} width="7" height="10" />{ddr5 && <rect className="mem-spd" x={w / 2 - 5} y="28" width="10" height="10" />}
      <path className="mem-gold" d={Array.from({ length: pins }, (_, i) => (Math.abs((i + 0.5) / pins - notch) < 0.6 / pins ? "" : `M${4 + i * 5} ${foot - 5}h3.2v9h-3.2Z`)).join("")} />
      <path className="mem-slot" d={`M-4 ${h}H${w + 4}V${h + 8}H-4Z`} />
    </svg>
  );
});

/** Memory that's part of the board: its chips, as many as there are. */
export function SolderedRow({ parts, use }: { parts: number; use?: number }) {
  const n = Math.min(16, parts), lit = use === undefined ? 0 : Math.round(use * n), w = 12 + n * 40;
  return (
    <svg className="mem-soldered" viewBox={`0 0 ${w} 56`} style={{ maxWidth: w * 1.4 }} aria-hidden="true">
      <rect className="mem-board" width={w} height="56" rx="4" />
      {Array.from({ length: n }, (_, i) => <rect key={i} className={i < lit ? "mem-chip is-lit" : "mem-chip"} x={11 + i * 40} y="11" width="28" height="34" rx="2" />)}
    </svg>
  );
}
