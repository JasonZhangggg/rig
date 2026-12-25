// How long an SSD lasts, as a line: what it has used so far, and where it runs out at its pace. The dot at the end drags,
// to try another pace. Up is life used, across is years.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { factWords, lifeAYear, paceThrough, yearsLeft, yearsWords, WEAR_LOW, type DriveLife } from "@rig/core";
import { pageZoom } from "../../appearance";
import { spring } from "../../spring";
import { useWidth } from "./useWidth";

export interface LifeOf { id: string; name: string; life: DriveLife }

const AHEAD = 10, TALL = 252, L = 8, R = 12, T = 26, B = 28;
const MOST = 20_000;
const dayWords = (gb: number) => (gb < 1 ? "Under 1 GB" : factWords(gb >= 10 ? Math.round(gb) * 1e9 : gb * 1e9, "bytes"));
const Y = (used: number) => TALL - B - (used / 100) * (TALL - T - B);
/** Where a line leaves the picture: used up, or ten years on. */
const endOf = (l: DriveLife, gb: number): [years: number, used: number] => { const y = yearsLeft(l, gb); return y <= AHEAD ? [y, 100] : [AHEAD, l.used + lifeAYear(l, gb) * AHEAD]; };

/** The picked drive's years left and pace in words, over the lines of every drive that has one. */
export function LifeLine({ drives, picked, onPick }: { drives: readonly LifeOf[]; picked: string; onPick: (id: string) => void }) {
  const at = drives.find((d) => d.id === picked)!, l = at.life;
  // What was tried stays with its drive, so a look at another one doesn't lose it.
  const [tried, setTried] = useState<Record<string, number>>({});
  const gb = tried[picked] ?? l.gbADay, mine = tried[picked] === undefined;
  const set = (v: number | null) => setTried((t) => { const n = { ...t }; if (v === null) delete n[picked]; else n[picked] = Math.min(MOST, Math.max(1, v)); return n; });
  const back = useRef<ReturnType<typeof spring>>();
  useEffect(() => () => back.current?.stop(), [picked]);
  const reset = () => {
    const home = Math.log(l.gbADay);
    back.current?.stop();
    back.current = spring(Math.log(gb), (x) => (Math.abs(x - home) < 1e-6 ? set(null) : set(Math.exp(x))), 0.35);
    back.current.to(home);
  };
  const drag = (v: number) => { back.current?.stop(); set(v); };
  const from = "days" in l.from ? `Over the last ${l.from.days} days` : `Its whole life, at ${Math.round(l.from.hoursADay)} h a day`;
  return (
    <div className="life">
      <div className="life-said">
        <b aria-live="polite">{yearsWords(yearsLeft(l, gb))} left</b>
        <dl>
          <div><dt>{mine ? "Written a day" : "If you wrote"}</dt><dd className="num">{dayWords(gb)}{mine ? <small>{from}</small> : <small>a day</small>}</dd></div>
          <div><dt>Runs out first</dt><dd>{l.first === "own" ? "Its own wear count" : `Its ${factWords(l.ratedTb! * 1e12, "bytes")} rating`}<small>{l.first === "own" ? `${Math.round(l.used)}% used${l.ratedTb ? `, rated for ${factWords(l.ratedTb * 1e12, "bytes")}` : ""}` : `${factWords(l.wroteTb * 1e12, "bytes")} written`}</small></dd></div>
        </dl>
        <button type="button" className="btn sm" style={mine ? { visibility: "hidden" } : undefined} tabIndex={mine ? -1 : undefined} onClick={reset}>Back to my pace</button>
      </div>
      <Chart drives={drives} at={at} gb={gb} onPick={onPick} onPace={drag} onReset={() => { back.current?.stop(); set(null); }} />
    </div>
  );
}

function Chart({ drives, at, gb, onPick, onPace, onReset }: { drives: readonly LifeOf[]; at: LifeOf; gb: number; onPick: (id: string) => void; onPace: (gb: number) => void; onReset: () => void }) {
  const { ref, px } = useWidth<HTMLDivElement>(), l = at.life;
  const back = Math.max(1, Math.ceil(Math.max(...drives.map((d) => d.life.years)))), wide = px >= 500;
  const X = (y: number) => L + ((y + back) / (back + AHEAD)) * (px - L - R);
  const year = new Date().getFullYear(), grab = useRef<[number, number] | null>(null);
  const years = useMemo(() => { const step = wide ? 2 : 4, out: number[] = []; for (let y = -Math.floor(back / step) * step; y <= AHEAD; y += step) out.push(y); return out; }, [back, wide]);
  // Names keep clear of each other, the picked drive's nearest its line.
  const taken: number[] = [], names = new Map([at, ...drives.filter((d) => d !== at)].map((d) => { let y = Y(d.life.used) - 12; while (taken.some((t) => Math.abs(t - y) < 16)) y -= 16; taken.push(y); return [d.id, y]; }));
  const [ey, eu] = endOf(l, gb), hx = X(ey), hy = Y(eu), left = hx > px - 210;

  const place = (e: PointerEvent) => { const r = ref.current!.getBoundingClientRect(), z = pageZoom(); return [(e.clientX - r.left) / z, (e.clientY - r.top) / z] as const; };
  const move = (e: PointerEvent) => {
    if (!grab.current) return;
    const [x, y] = place(e), px_ = Math.max(X(0) + 6, x - grab.current[0]), py = Math.min(Y(l.used) - 1, Math.max(Y(100), y - grab.current[1]));
    onPace(paceThrough(l, ((px_ - X(0)) / (X(AHEAD) - X(0))) * AHEAD, ((TALL - B - py) / (TALL - T - B)) * 100));
  };
  const key = (e: KeyboardEvent) => {
    const by = { ArrowRight: 1.1, ArrowUp: 1.1, ArrowLeft: 1 / 1.1, ArrowDown: 1 / 1.1, PageUp: 2, PageDown: 0.5 }[e.key];
    if (!by && e.key !== "Home") return;
    e.preventDefault();
    if (by) onPace(gb * by); else onReset();
  };
  return (
    <div ref={ref} className="life-chart">
      {px > 0 && (
        <>
          <svg width={px} height={TALL} aria-hidden="true">
            {years.map((y) => <g key={y}><path className="ax" d={`M${X(y)} ${T}V${TALL - B}`} />{y !== 0 && <text x={X(y)} y={TALL - 8} textAnchor={X(y) < 24 ? "start" : y === AHEAD ? "end" : "middle"}>{year + y}</text>}</g>)}
            <path className="cap" d={`M${L} ${Y(100)}H${px - R}`} /><text x={L} y={Y(100) - 8}>Used up</text>
            <path className="cap" d={`M${L} ${Y(100 - WEAR_LOW)}H${px - R}`} /><text x={L} y={Y(100 - WEAR_LOW) - 6}>Rig warns you</text>
            <path className="now" d={`M${X(0)} ${T}V${TALL - B}`} /><text className="is-now" x={X(0)} y={TALL - 8} textAnchor="middle">Now</text>
            {[...drives.filter((d) => d !== at), at].map((d) => {
              const on = d === at, [y, u] = endOf(d.life, on ? gb : d.life.gbADay), start = `${X(-d.life.years)} ${Y(0)}`, here = `${X(0)} ${Y(d.life.used)}`, end = `${X(y)} ${Y(u)}`;
              const said = `${d.name}, ${Math.round(d.life.used)}% used`;
              return (
                <g key={d.id} className={on ? "is-on" : undefined} onClick={on ? undefined : () => onPick(d.id)}>
                  <path className="was" d={`M${start}L${here}`} /><path className="will" d={`M${here}L${end}`} />
                  {!on && <path className="hit" d={`M${start}L${here}L${end}`} />}
                  {on && <><circle cx={X(-d.life.years)} cy={Y(0)} r={4} /><circle cx={X(0)} cy={Y(d.life.used)} r={5} /></>}
                  {wide ? <text className="name" {...(said.length * 7 > X(0) - 10 ? { x: 0, textAnchor: "start" as const } : { x: X(0) - 10, textAnchor: "end" as const })} y={names.get(d.id)}>{said}</text> : on && <text className="name" x={X(0) + 12} y={Y(d.life.used) + (d.life.used > 10 ? 18 : -12)}>{Math.round(d.life.used)}% used</text>}
                </g>
              );
            })}
          </svg>
          <button type="button" className={`life-dot${left ? " is-left" : ""}`} role="slider" aria-label="If you wrote this much a day" aria-valuemin={1} aria-valuemax={MOST} aria-valuenow={Math.round(gb)}
            aria-valuetext={`${dayWords(gb)} a day, ${yearsWords(yearsLeft(l, gb)).toLowerCase()} left`} style={{ transform: `translate(${hx}px, ${hy}px)${left ? " translateX(calc(-100% + 11px))" : ""}` }} onKeyDown={key}
            onPointerDown={(e) => { if (grab.current) return; const [x, y] = place(e); grab.current = [x - hx, y - hy]; e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={move} onPointerUp={() => { grab.current = null; }} onPointerCancel={() => { grab.current = null; }}>
            <i /><span>{dayWords(gb)} a day</span>
          </button>
        </>
      )}
    </div>
  );
}
