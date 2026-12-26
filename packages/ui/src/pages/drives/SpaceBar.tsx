// What's on a drive as blocks, to scale, and the biggest things in one of them as blocks under it. Pressing a
// piece shows that one's.
import { useState } from "react";
import { spaceText, type DriveFill, type DriveMap } from "@rig/core";
import { useTip } from "../../components/Tip";
import { useWidth } from "./useWidth";
import { freeOf, isFull, totalOf, usedOf } from "./StorageMap";

/** A name with its size under it needs about this many pixels; a thinner piece leaves both to its card. */
const roomFor = (name: string, size: string) => Math.max(name.length * 7.4, size.length * 6.6) + 26;

function Said({ px, name, gb }: { px: number; name: string; gb: number }) {
  const size = spaceText(gb);
  return px > roomFor(name, size) ? <><b>{name}</b> <small>{size}</small></> : px > 72 ? <b>{name}</b> : null;
}

export function SpaceBar({ d }: { d: DriveMap }) {
  const [chosen, setOn] = useState<string | null>(null), { ref, px } = useWidth<HTMLDivElement>(), tip = useTip();
  const total = totalOf(d), free = freeOf(d), pieces = d.fills.filter((f) => f.kind !== "free" && f.gb > 0);
  if (!(total > 0) || !d.volumes.length) return null;
  const share = (gb: number) => { const p = (gb / total) * 100; return p < 1 ? "Under 1%" : `${Math.round(p)}%`; };
  // The biggest piece is open until another is pressed.
  const picked = pieces.find((f) => f.label === chosen && f.top?.length) ?? pieces.find((f) => f.top?.length);
  const mark = (name: string, gb: number) => tip.on({ title: name, rows: [{ name: "Size", value: spaceText(gb) }, { name: "Share", value: share(gb) }] });
  const inside = picked ? kidsOf(picked) : [];
  return (
    <div ref={ref}>
      <div className={`sbar${d.scanning ? " is-scanning" : ""}`} role="group" aria-label={`What's on ${d.model}`}>
        {pieces.map((f) => (
          <button key={f.kind + f.label} type="button" style={{ flexGrow: f.gb }} aria-label={`${f.label}, ${spaceText(f.gb)}`} {...(f.top?.length ? { "aria-pressed": f === picked } : { "aria-disabled": true })}
            {...mark(f.label, f.gb)} onClick={() => f.top?.length && setOn(f.label)}>
            <Said px={(f.gb / total) * px} name={f.label} gb={f.gb} />
          </button>
        ))}
        <span className={`sbar-free${isFull(d) ? " is-look" : ""}`} style={{ flexGrow: free }} {...mark("Free", free)}>{(free / total) * px > 92 && <><b>{spaceText(free)}</b> <small>free</small></>}</span>
      </div>
      {picked && (
        <div className="sbar-in">
          <ul key={picked.label} className="sbar is-in" aria-label={`Biggest in ${picked.label}`}>
            {inside.map((k) => <li key={k.name} style={{ flexGrow: k.gb }} {...mark(k.name, k.gb)}><Said px={(k.gb / picked.gb) * px} name={k.name} gb={k.gb} /><span className="sr-only">{k.name}, {spaceText(k.gb)}</span></li>)}
          </ul>
        </div>
      )}
      {tip.node}
      <span className="sr-only">{`${spaceText(usedOf(d))} of ${spaceText(total)} used`}</span>
    </div>
  );
}

/** The named things in a piece, and what's left of it. */
function kidsOf(f: DriveFill): { name: string; gb: number }[] {
  const top = f.top ?? [], rest = f.gb - top.reduce((n, t) => n + t.gb, 0);
  return [...top, ...(rest >= 1 ? [{ name: "The rest", gb: rest }] : [])];
}
