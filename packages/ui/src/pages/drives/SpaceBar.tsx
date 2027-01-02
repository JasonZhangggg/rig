// What's on a drive as blocks sized by what fills it, with what's free beside them. The biggest things in the pressed
// block are a list next to it.
import { useState } from "react";
import { spaceText, type DriveFill, type DriveMap } from "@rig/core";
import { copy, menuOn } from "../../components/Menu";
import { useTip } from "../../components/Tip";
import { useWidth } from "./useWidth";
import { freeOf, isFull, totalOf, usedOf } from "./StorageMap";
import { treemap } from "./treemap";

/** As high as its blocks need to be near square, within reason. */
const highOf = (px: number) => Math.round(Math.min(320, Math.max(220, px * 0.54)));
const GAP = 2;
/** The least a block needs for its size with its name under it, by a size as long as "39 GB". */
const LABEL = { w: 68, h: 50 };

/** A size with its name under it, as much of them as the block has room for. The rest is on its card. */
function Said({ w, h, name, size }: { w: number; h: number; name: string; size: string }) {
  if (w > Math.max(size.length * 11, name.length * 6.8) + 22 && h > 62) return <><b className="is-big">{size}</b><small>{name}</small></>;
  return w > size.length * 8.5 + 22 && h >= LABEL.h - GAP ? <><b>{size}</b><small>{name}</small></> : null;
}

/** `pick`: what's in a piece is said beside the blocks, so which one is open is kept there and its list stays out. */
export function SpaceBar({ d, pick }: { d: DriveMap; pick?: { label: string | null; on: (label: string) => void } }) {
  const [own, setOwn] = useState<string | null>(null), chosen = pick ? pick.label : own, setOn = pick?.on ?? setOwn, { ref, px } = useWidth<HTMLDivElement>(), tip = useTip();
  const total = totalOf(d), free = freeOf(d), pieces = d.fills.filter((f) => f.kind !== "free" && f.gb > 0).sort((a, b) => b.gb - a.gb);
  if (!(total > 0) || !d.volumes.length) return null;
  const share = (gb: number) => { const p = (gb / total) * 100; return p < 1 ? "Under 1%" : `${Math.round(p)}%`; };
  // The biggest piece is open until another is pressed.
  const picked = pieces.find((f) => f.label === chosen && f.top?.length) ?? pieces.find((f) => f.top?.length);
  const mark = (name: string, gb: number) => tip.on({ title: name, rows: [{ name: "Size", value: spaceText(gb) }, { name: "Share", value: share(gb) }] });
  const high = highOf(px), used = px * (1 - free / total), boxes = treemap(pieces.map((f) => f.gb), used, high, LABEL);
  // Before it's measured, and where nothing measures it, the blocks still stand there to be pressed.
  const at = (i: number) => { const b = boxes.find((x) => x.i === i); return b && { left: b.x, top: b.y, width: Math.max(2, b.w - (b.x + b.w < used - 1 || free > 0 ? GAP : 0)), height: Math.max(2, b.h - (b.y + b.h < high - 1 ? GAP : 0)) }; };
  return (
    <div className="smap-row">
      <div ref={ref} className={`smap${d.scanning ? " is-scanning" : ""}`} style={{ height: high }} role="group" aria-label={`What's on ${d.model}`}>
        {pieces.map((f, i) => {
          const box = at(i);
          return (
            <button key={f.kind + f.label} type="button" style={box} aria-label={`${f.label}, ${spaceText(f.gb)}`} {...(f.top?.length ? { "aria-pressed": f === picked } : { "aria-disabled": true })}
              {...mark(f.label, f.gb)} onClick={() => f.top?.length && setOn(f.label)}
              {...menuOn(f.label, () => [!!f.top?.length && { label: "What's in it", run: () => setOn(f.label) }, "line", { label: "Copy", run: () => copy(`${f.label}: ${spaceText(f.gb)}`) }, !!f.top?.length && { label: "Copy what's in it", run: () => copy(kidsOf(f).map((k) => `${k.name}\t${spaceText(k.gb)}`).join("\n")) }])}>
              {box && <Said w={box.width} h={box.height} name={f.label} size={spaceText(f.gb)} />}
            </button>
          );
        })}
        {free > 0 && <span className={`smap-free${isFull(d) ? " is-look" : ""}`} style={{ left: used }} {...mark("Free", free)}><Said w={px - used} h={high} name="Free" size={spaceText(free)} /></span>}
      </div>
      {picked && !pick && (
        <div className="smap-in">
          <h4>{`Biggest in ${picked.label}`}</h4>
          <ul aria-label={`Biggest in ${picked.label}`}>{kidsOf(picked).map((k) => <li key={k.name}><span>{k.name}</span> <b>{spaceText(k.gb)}</b></li>)}</ul>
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
