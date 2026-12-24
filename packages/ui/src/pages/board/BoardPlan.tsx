// The motherboard from above, flat, from the same items the 3D board is built of (BoardShape.items). What's in use is
// light, what's free is dashed and the rest is dark. A dark object on the page in both themes, as every part Rig draws.
import { memo } from "react";
import { portsOf, type BoardItem, type BoardShape } from "@rig/core";
import { batteryAt, centre, covered, frameOf, GUTTER, isKnown, soundCaps, type Placed } from "./planLayout";

/** How an item is drawn now: lit for in use, dashed for free, picked for where a new part goes, or its heat, 0 to 1. */
export type Look = "used" | "free" | "pick" | number;
export interface PlanLead extends Placed { /** The item its line ends on, and where. */ item: string; at: [number, number] }

const HOLES: Record<BoardShape["form"], [number, number][]> = {
  atx: [[8, 8], [8, 160], [8, 297], [150, 8], [150, 297], [236, 8], [236, 160], [236, 297]], eatx: [[8, 8], [8, 160], [8, 297], [150, 8], [150, 297], [269, 8], [269, 160], [269, 297]],
  matx: [[8, 8], [8, 160], [8, 236], [236, 8], [236, 160], [236, 236]], itx: [[8, 8], [8, 162], [162, 8], [162, 162]],
};
const R = ({ x, y, w, h, r = 1, c = "p" }: { x: number; y: number; w: number; h: number; r?: number; c?: string }) => <rect className={c} x={x} y={y} width={w} height={h} rx={r} />;
const range = (from: number, to: number, step: number) => Array.from({ length: Math.max(0, Math.floor((to - from) / step) + 1) }, (_, i) => from + i * step);

/** What stands in or on an item, drawn over its outline. */
function Detail({ i, used, count }: { i: BoardItem; used: boolean; count: number }) {
  const { u, v, w, h } = i;
  switch (i.kind) {
    case "socket": return <R x={u + w * 0.17} y={v + h * 0.17} w={w * 0.66} h={h * 0.66} r={2} c="met" />;
    case "chipset": return <path className="fin" d={range(v + 7, v + h - 6, 7).map((y) => `M${u + 5} ${y}h${w - 10}`).join("")} />;
    case "heatsink": return <path className="fin" d={w > h ? range(u + 6, u + w - 5, 6).map((x) => `M${x} ${v + 3}v${h - 6}`).join("") : range(v + 6, v + h - 5, 6).map((y) => `M${u + 3} ${y}h${w - 6}`).join("")} />;
    case "io": return <>{range(v + 6, v + h - 20, 23).map((y) => <R key={y} x={u + 3} y={y} w={w - 7} h={16} c="port" />)}</>;
    case "power": return i.pins ? <path className="pin" d={range(0, i.pins.rows - 1, 1).flatMap((r) => range(0, i.pins!.cols - 1, 1).map((c) => `M${(u + ((c + 0.5) * w) / i.pins!.cols - 0.9).toFixed(1)} ${(v + ((r + 0.5) * h) / i.pins!.rows - 0.9).toFixed(1)}h1.8v1.8h-1.8z`)).join("")} /> : null;
    case "m2": return used ? <><R x={u + 6} y={v + h * 0.2} w={w * 0.17} h={h * 0.6} c="ic" /><R x={u + w * 0.34} y={v + h * 0.16} w={w * 0.24} h={h * 0.68} c="ic" /><R x={u + w * 0.64} y={v + h * 0.16} w={w * 0.24} h={h * 0.68} c="ic" /></> : null;
    case "dimm": return used ? <path className="fin" d={range(v + 12, v + h - 10, 14).map((y) => `M${u + 1} ${y}h${w - 2}`).join("")} /> : null;
    case "sata": {
      // One mark for each port, as many lit as there are drives. Windows doesn't say which.
      const n = portsOf(i), cols = n > 1 ? 2 : 1, rows = Math.ceil(n / cols), pw = w / cols, ph = h / rows;
      return <>{range(0, n - 1, 1).map((k) => <R key={k} x={u + (k % cols) * pw + 0.7} y={v + Math.floor(k / cols) * ph + 0.7} w={pw - 1.4} h={ph - 1.4} c={k < count ? "cell on" : "cell"} />)}</>;
    }
    default: return null;
  }
}

export const BoardPlan = memo(function BoardPlan({ board, looks, leads, over, sata, quiet }: {
  board: BoardShape;
  /** How each item is drawn, by id. One that isn't here is dark. */
  looks: ReadonlyMap<string, Look>;
  leads: readonly PlanLead[];
  /** The item or name under the pointer. */
  over: string | null;
  /** How many drives are on the SATA ports. */
  sata: number;
  /** A view of a few places: everything else steps back. */
  quiet: boolean;
}) {
  const f = frameOf(board), battery = batteryAt(board), y = (p: Placed) => (p.y / 100) * f.h - f.top;
  const cls = (id: string) => { const l = looks.get(id); return `it${l === undefined ? quiet ? " dim" : "" : typeof l === "number" ? " hot" : ` is-${l}`}${over === id ? " on" : ""}`; };
  const heat = (id: string) => { const l = looks.get(id); return typeof l === "number" ? { ["--heat" as string]: `${Math.round(l * 100)}%` } : undefined; };
  const caps = soundCaps(board), named = isKnown(board);
  return (
    <svg className="bp-plan" viewBox={`0 ${-f.top} ${f.w} ${f.h}`} aria-hidden="true">
      <rect className="pcb" width={board.w} height={board.h} rx="4" />
      {HOLES[board.form].filter((at) => !covered(board, at, 2.6)).map(([x, z]) => <circle key={`${x} ${z}`} className="hole" cx={x} cy={z} r="2.6" />)}
      {caps.length > 0 && <g className={cls("sound")} data-item="sound">{caps.map(([x, z]) => <circle key={`${x} ${z}`} className="p" cx={x} cy={z} r="3.4" />)}</g>}
      {board.items.map((i) => (
        <g key={i.id} className={cls(i.id)} data-item={i.id} style={heat(i.id)}>
          {i === battery ? <circle className="p" cx={centre(i)[0]} cy={centre(i)[1]} r={Math.min(i.w, i.h) / 2} /> : i.kind !== "sata" && <R x={i.u} y={i.v} w={i.w} h={i.h} r={i.kind === "socket" || i.kind === "chipset" ? 3 : 1.2} />}
          <Detail i={i} used={looks.get(i.id) === "used"} count={sata} />
          {named && i.name && (i.kind === "pcie" || i.kind === "m2") && <text x={i.u + 1} y={i.v - 2}>{i.name}</text>}
        </g>
      ))}
      {battery && !board.items.some((i) => i === battery) && <g className={cls("battery")} data-item="battery"><circle className="p" cx={centre(battery)[0]} cy={centre(battery)[1]} r="10" /></g>}
      {leads.map((l) => {
        const left = l.side === "left", x0 = left ? -GUTTER : board.w + GUTTER;
        return <g key={l.id} className={`ld${over === l.item || over === l.id ? " on" : ""}`}><path d={`M${x0} ${y(l).toFixed(1)}L${left ? -4 : board.w + 4} ${y(l).toFixed(1)}L${l.at[0]} ${l.at[1]}`} /><circle cx={l.at[0]} cy={l.at[1]} r="1.8" /></g>;
      })}
    </svg>
  );
});
