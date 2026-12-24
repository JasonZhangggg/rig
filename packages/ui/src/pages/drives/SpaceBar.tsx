// What's on a drive as one bar, to scale. Pressing a piece shows the biggest things in it in a second bar under the first.
import { useState } from "react";
import { spaceText, type DriveFill, type DriveMap } from "@rig/core";
import { useTip } from "../../components/Tip";
import { useWidth } from "./useWidth";
import { freeOf, isFull, totalOf, usedOf } from "./StorageMap";

/** A name and its size need about this many pixels; a thinner piece says them in its card. */
const roomFor = (name: string, size: string) => name.length * 7.4 + size.length * 6.6 + 26;

function Said({ px, name, gb }: { px: number; name: string; gb: number }) {
  const size = spaceText(gb);
  return px > roomFor(name, size) ? <>{name} <small>{size}</small></> : null;
}

export function SpaceBar({ d }: { d: DriveMap }) {
  const [on, setOn] = useState<string | null>(null), { ref, px } = useWidth<HTMLDivElement>(), tip = useTip();
  const total = totalOf(d), free = freeOf(d), pieces = d.fills.filter((f) => f.kind !== "free" && f.gb > 0);
  if (!(total > 0) || !d.volumes.length) return null;
  const share = (gb: number) => { const p = (gb / total) * 100; return p < 1 ? "Under 1%" : `${Math.round(p)}%`; };
  const picked = pieces.find((f) => f.label === on && f.top?.length);
  const mark = (name: string, gb: number) => tip.on({ title: name, rows: [{ name: "Size", value: spaceText(gb) }, { name: "Share", value: share(gb) }] });
  const inside = picked ? kidsOf(picked) : [];
  return (
    <div ref={ref}>
      <div className={`sbar${d.scanning ? " is-scanning" : ""}`} role="group" aria-label={`What's on ${d.model}`}>
        {pieces.map((f) => (
          <button key={f.kind + f.label} type="button" style={{ flexGrow: f.gb }} aria-label={`${f.label}, ${spaceText(f.gb)}`} {...(f.top?.length ? { "aria-pressed": on === f.label } : { "aria-disabled": true })}
            {...mark(f.label, f.gb)} onClick={() => f.top?.length && setOn(on === f.label ? null : f.label)}>
            <Said px={(f.gb / total) * px} name={f.label} gb={f.gb} />
          </button>
        ))}
        <span className={`sbar-free${isFull(d) ? " is-look" : ""}`} style={{ flexGrow: free }} {...mark("Free", free)}>{(free / total) * px > 92 && <>{spaceText(free)} <small>free</small></>}</span>
      </div>
      {/* Its place is always there, so nothing under it moves. */}
      <div className="sbar-in" aria-live="polite">
        {picked && (
          <ul key={picked.label} className="sbar is-in" aria-label={`Biggest in ${picked.label}`}>
            {inside.map((k) => <li key={k.name} style={{ flexGrow: k.gb }} {...mark(k.name, k.gb)}><Said px={(k.gb / picked.gb) * px} name={k.name} gb={k.gb} /><span className="sr-only">{k.name}, {spaceText(k.gb)}</span></li>)}
          </ul>
        )}
      </div>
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
