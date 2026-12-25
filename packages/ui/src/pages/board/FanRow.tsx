// The fans on the board's own headers, each turning at a twentieth of its speed, with how hard it's driven where the board
// says. They stand under the board: few boards say which header a fan is on.
import { memo, useEffect, useRef } from "react";
import { useTip } from "../../components/Tip";
import { lastOnly } from "../../heatWords";
import { useLoops, type Loop, type Loops } from "../../motion";
import { useApp } from "../../state";

const BLADES = Array.from({ length: 7 }, (_, i) => (i * 360) / 7);
/** Drawn at this share of the real speed: whole, blades only blur. */
const SLOWED = 20;

const Blades = memo(function Blades({ loops, rpm }: { loops: Loops; rpm: number }) {
  const ref = useRef<SVGSVGElement>(null), run = useRef<Loop | null>(null);
  useEffect(() => { const l = run.current = loops.add(ref.current!, [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], 1000); return () => { l.stop(); run.current = null; }; }, [loops]);
  useEffect(() => run.current?.pace(rpm / 60 / SLOWED), [rpm]);
  return <span className="bf-fan" aria-hidden="true"><svg ref={ref} viewBox="-24 -24 48 48">{BLADES.map((a) => <path key={a} transform={`rotate(${a})`} d="M-1 -6C-2 -11 0 -16 4.5 -19.2C7.5 -18 9.7 -16.3 11.5 -14C7 -13 3.5 -10 2.5 -5z" />)}</svg></span>;
});

export function FanRow() {
  const { pc } = useApp();
  const box = useRef<HTMLElement>(null), loops = useLoops(box), tip = useTip();
  const readings = pc.readings, still = lastOnly(pc);
  const rows = (pc.board?.fans ?? []).map((f) => ({ ...f, rpm: readings?.find((r) => r.id === f.id)?.value, set: readings?.find((r) => r.type === "control" && r.name === f.name && r.id.startsWith(f.id.split("/fan/")[0]))?.value }));
  if (!rows.length) return null;
  return (
    <section ref={box} className={`bf${still ? " is-still" : ""}`} aria-labelledby="bf-h">
      <h2 id="bf-h">Fan headers</h2>
      <ul>
        {rows.map((r) => (
          <li key={r.id} {...tip.on({ title: r.name, note: `Drawn at 1/${SLOWED} of its speed${/\d/.test(r.name) && !/cpu|sys|cha/i.test(r.name) ? ". The board doesn't say which header it's on" : ""}` })}>
            <Blades loops={loops} rpm={still ? 0 : r.rpm ?? 0} />
            <span>{r.name}</span>
            <b>{r.rpm ? <>{Math.round(r.rpm).toLocaleString("en-US")}<small> rpm</small></> : <small>{r.rpm === 0 ? "Not spinning" : "No reading"}</small>}{r.set != null && <small>, set to {Math.round(r.set)}%</small>}</b>
          </li>
        ))}
      </ul>
      {tip.node}
    </section>
  );
}
