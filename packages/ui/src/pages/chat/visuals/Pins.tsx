// A small header's pins as they sit on the board, each wire's name beside the pins it goes on. The wire asked about is blue.
import type { CSSProperties } from "react";
import type { PinsVisual } from "@rig/core";

type Pin = PinsVisual["pins"][number];
/** Pins side by side that one plug goes on: a button's two, or a light's + and −. */
interface Run { name: string; lit: boolean; line: number; from: number; to: number }

const SIGN = /\s*([+−-])$/;
const nameOf = (p: Pin) => p.name?.replace(SIGN, "") ?? "";
/** In a narrow chat a pin has less room than the longest name on a header, so that one may break. */
const soft = (s: string) => s.replace("Headphones", "Head\u00ADphones");

/** Each line of pins cut into runs of one name. A header on end is read down its columns, as its names stand beside it. */
function runsOf(v: PinsVisual, onEnd: boolean): Run[] {
  const lines = onEnd ? v.cols : v.rows, long = onEnd ? v.rows : v.cols, out: Run[] = [];
  for (let line = 0; line < lines; line++) for (let k = 0; k < long; k++) {
    const p = v.pins[onEnd ? k * v.cols + line : line * v.cols + k], name = p && nameOf(p), last = out[out.length - 1];
    if (!name) continue;
    if (last && last.line === line && last.to === k && last.name === name && SIGN.test(p.name!) === SIGN.test(v.pins[onEnd ? (k - 1) * v.cols + line : line * v.cols + k - 1].name!)) last.to = k + 1;
    else out.push({ name, lit: !!p.lit, line, from: k, to: k + 1 });
  }
  return out;
}

export function Pins({ v }: { v: PinsVisual }) {
  const onEnd = v.rows > 2, picked = v.pins.some((p) => p.lit);
  // The pins fill the middle of the grid; names go over the first line and under the last, or to its left and right.
  const before = onEnd ? v.cols === 2 : v.rows === 2, at = (k: number) => k + (before ? 2 : 1);
  const cell = (i: number): CSSProperties => { const c = i % v.cols, r = Math.floor(i / v.cols); return onEnd ? { gridColumn: at(c), gridRow: r + 1 } : { gridColumn: c + 1, gridRow: at(r) }; };
  return (
    <div className="viz-pins" data-on-end={onEnd || undefined} data-picked={picked || undefined} style={{ "--cols": v.cols } as CSSProperties}>
      <i className="viz-pins-base" style={onEnd ? { gridColumn: `${at(0)} / ${at(v.cols)}`, gridRow: `1 / ${v.rows + 1}` } : { gridColumn: `1 / ${v.cols + 1}`, gridRow: `${at(0)} / ${at(v.rows)}` }} />
      {v.pins.map((p, i) => !p.gone && (
        <i key={p.n} className="viz-pin num" data-lit={p.lit} data-empty={p.name ? undefined : ""} data-first={p.n === 1 || undefined} style={cell(i)}>{(p.name && SIGN.exec(p.name)?.[1]) || p.n}</i>
      ))}
      {runsOf(v, onEnd).map((r) => {
        const first = before && r.line === 0, lines = `${r.from + 1} / ${r.to + 1}`, off = first ? 1 : at(onEnd ? v.cols : v.rows);
        return <span key={`${r.line}-${r.from}`} className="viz-pin-name" data-lit={r.lit || undefined} data-side={first ? "before" : "after"} data-wide={r.to - r.from > 1 || undefined} style={onEnd ? { gridColumn: off, gridRow: lines } : { gridColumn: lines, gridRow: off }}>{soft(r.name)}</span>;
      })}
    </div>
  );
}
