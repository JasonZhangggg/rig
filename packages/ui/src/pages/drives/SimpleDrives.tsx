// Storage, simply: every drive to one scale, with what fills it and what's left, then how each is doing.
import { useMemo, type CSSProperties, type ReactNode } from "react";
import { driveOrder, spaceText, type DriveMap } from "@rig/core";
import { useAppSelector } from "../../state";
import { roundTicks } from "../simple/chartScale";
import { useClearLine } from "./FreeSpace";
import { briefName, freeOf, isFull, kindOf, lettersOf, totalOf, usedOf, useDrivesNow } from "./StorageMap";
import { useWidth } from "./useWidth";

const NONE: readonly DriveMap[] = [];
/** A bar this wide has room for what fills it, piece by piece. A narrower one says only how much is in use. */
const ROOM = 300;
const TB = 1024;

export function SimpleDrives({ onClear, children }: { onClear: () => void; /** How each drive is doing. */ children: ReactNode }) {
  const drives = useAppSelector((c) => c.pc.drives, Object.is) ?? NONE, now = useDrivesNow(), { size: cleared } = useClearLine(), { ref, px } = useWidth<HTMLDivElement>();
  const order = useMemo(() => driveOrder(drives).filter((i) => !drives[i].blank && totalOf(drives[i]) > 0), [drives]);
  const most = Math.max(0, ...order.map((i) => totalOf(drives[i]))), unit = most >= 2 * TB ? TB : 1;
  return (
    <div className="sp" data-view="simple">
      {order.length > 0 && (
        <section className="sp-drives" aria-label="What fills each drive">
          <div className="sp-h"><h2>What fills each drive</h2>{order.length > 1 && <span>All to one scale</span>}</div>
          <div ref={ref}>
            {order.map((i) => <Bar key={i} d={drives[i]} kind={kindOf(drives[i])} name={briefName(drives[i], now.get(i))} share={totalOf(drives[i]) / most} px={px} clear={drives[i].system && cleared ? <button type="button" className="f-link" aria-haspopup="dialog" onClick={onClear}>{cleared} can be cleared</button> : null} />)}
            <div className="sp-gb" aria-hidden="true">{roundTicks(0, most / unit).map((v) => <span key={v} style={{ left: `${((v * unit) / most) * 100}%` }}>{v ? `${v} ${unit === TB ? "TB" : "GB"}` : "0"}</span>)}</div>
          </div>
        </section>
      )}
      {children}
    </div>
  );
}

function Bar({ d, name, kind, share, px, clear }: { d: DriveMap; name: string; kind: string; /** Of the largest drive. */ share: number; px: number; clear: ReactNode }) {
  const total = totalOf(d), used = usedOf(d), free = freeOf(d), letters = lettersOf(d), files = d.volumes.length > 0;
  const all = !files ? [] : d.fills.filter((f) => f.kind !== "free" && f.gb > 0).map((f) => ({ name: f.label, gb: f.gb }));
  const parts = px * share >= ROOM && all.length > 1 ? all : files && used > 0 ? [{ name: "In use", gb: used }] : [];
  // Each name stands under the start of its piece, or as near it as the name before leaves room for.
  let from = 0, end = -Infinity;
  const at = parts.map((p) => { const x = Math.max((from / total) * share * px, end); from += p.gb; end = x + Math.max(p.name.length * 6.6 + 16, spaceText(p.gb).length * 7.6) + 14; return x; });
  // Names that run past the end stand in lines of their own in place of under their pieces.
  const flows = end > px + 14;
  return (
    <div className="sp-drive">
      <p><b>{letters && `${letters} `}{name}</b><span>{files ? kind : `${kind}, no drive letter`}</span>{files ? <em className={isFull(d) ? "is-look" : undefined}><b>{spaceText(free)}</b> free of {spaceText(total)}</em> : <em><b>{spaceText(total)}</b></em>}</p>
      <div className="sp-bar" style={{ width: `${share * 100}%` }} aria-hidden="true">{parts.map((p, i) => <i key={p.name} style={{ width: `${(p.gb / total) * 100}%`, "--i": i } as CSSProperties} />)}</div>
      {(parts.length > 0 || clear) && <div className={`sp-key${flows ? " is-flowing" : clear && end > px - 190 ? " is-under" : ""}`}><ul>{parts.map((p, i) => <li key={p.name} style={{ left: at[i], "--i": i } as CSSProperties}><b>{spaceText(p.gb)}</b><span>{p.name}</span></li>)}</ul>{clear}</div>}
    </div>
  );
}
