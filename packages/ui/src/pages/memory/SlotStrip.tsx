import type { MemorySlot } from "@rig/core";
import { formatTemp } from "@rig/core";
import { useTempUnit } from "../../state";

const gb = (mb: number) => `${mb >= 1024 ? Number((mb / 1024).toFixed(1)) : mb} ${mb >= 1024 ? "GB" : "MB"}`;

/** The memory slots in the board's order, each with the stick in it, the free ones left open. */
export function SlotStrip({ slots }: { slots: MemorySlot[] }) {
  const unit = useTempUnit();
  return (
    <ul className="slot-strip" aria-label="Memory slots" data-fact="ram.slotMap ram.slot">
      {slots.map((s, i) => (
        <li key={`${s.name}-${i}`} className={s.free ? "is-free" : undefined}>
          <span className="slot-name"><i>{s.name || `Slot ${i + 1}`}{s.called && <small> {s.called}</small>}</i>{s.temp !== undefined && <em className="num">{formatTemp(s.temp, unit)}</em>}</span>
          {s.free ? <span className="slot-free">Free</span> : (
            <>
              <b>{[s.mb && gb(s.mb), s.maker].filter(Boolean).join(" ") || "A stick"}</b>
              {s.partNumber && <span>{s.partNumber}</span>}
              {s.chips && <span>{s.chips}</span>}
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
