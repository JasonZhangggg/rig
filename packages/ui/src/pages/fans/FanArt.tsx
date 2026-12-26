// A fan as it is: a dark frame and a rotor turning at a twentieth of its real speed, so 1,200 rpm is one turn a second.
import { memo, useEffect, useRef } from "react";
import type { Loop, Loops } from "../../motion";

const SLOWER = 20, HUB = 13;
const at = (r: number, a: number) => `${(50 + r * Math.cos(a)).toFixed(2)} ${(50 + r * Math.sin(a)).toFixed(2)}`;
/** `n` blades as one path, each swept back by `sweep` radians on its way out. */
function blades(n: number, out: number, sweep: number): string {
  const w = (2 * Math.PI) / n;
  return Array.from({ length: n }, (_, i) => {
    const a = i * w;
    return `M${at(HUB, a)}Q${at(out * 0.62, a + sweep * 0.28)} ${at(out, a + sweep)}A${out} ${out} 0 0 1 ${at(out, a + sweep + w * 0.66)}Q${at(out * 0.6, a + sweep * 0.5 + w * 0.55)} ${at(HUB, a + w * 0.78)}Z`;
  }).join("");
}
const CASE = blades(9, 44, 0.62), CARD = blades(11, 43, 0.5);

const Rotor = memo(function Rotor({ loops, rpm, card }: { loops: Loops; rpm: number; card?: boolean }) {
  const ref = useRef<SVGSVGElement>(null), loop = useRef<Loop>();
  useEffect(() => { const l = loop.current = loops.add(ref.current!, [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], 1000); return l.stop; }, [loops]);
  useEffect(() => { loop.current?.pace(rpm / 60 / SLOWER); }, [rpm]);
  return <svg ref={ref} viewBox="0 0 100 100"><path className="fan-blades" d={card ? CARD : CASE} /><circle className="fan-hub" cx="50" cy="50" r="14.5" /><path className="fan-tick" d="M50 40.5h.01" /></svg>;
});

const SCREWS = [[7, 7], [93, 7], [7, 93], [93, 93]];
export function CaseFan({ loops, rpm }: { loops: Loops; rpm: number }) {
  return (
    <span className={`fan-art${rpm ? "" : " is-off"}`} aria-hidden="true">
      <svg viewBox="0 0 100 100"><rect className="fan-frame" width="100" height="100" rx="7" /><circle className="fan-well" cx="50" cy="50" r="46.5" />{SCREWS.map(([x, y]) => <circle key={`${x} ${y}`} className="fan-screw" cx={x} cy={y} r="2.6" />)}</svg>
      <i><Rotor loops={loops} rpm={rpm} /></i>
    </span>
  );
}

/** The card's cooler with as many fans as it has. All of them turn at the fastest one's speed. */
export function CardFans({ loops, rpms }: { loops: Loops; rpms: readonly number[] }) {
  const n = rpms.length, wide = n * 100 + 10;
  return (
    <span className={`fan-art is-card${rpms.some((r) => r) ? "" : " is-off"}`} style={{ aspectRatio: `${wide} / 100` }} aria-hidden="true">
      <svg viewBox={`0 0 ${wide} 100`}>
        <rect className="fan-frame" width={wide} height="100" rx="7" />
        <path className="fan-fins" d={Array.from({ length: Math.floor(wide / 10.4) }, (_, i) => `M${6 + i * 10.4} 3v94`).join("")} />
        {rpms.map((_, i) => <circle key={i} className="fan-well" cx={55 + i * 100} cy="50" r="45.5" />)}
      </svg>
      {rpms.map((r, i) => <i key={i} style={{ left: `${((10 + i * 100) / wide) * 100}%`, width: `${(90 / wide) * 100}%` }}><Rotor loops={loops} rpm={r} card /></i>)}
    </span>
  );
}
