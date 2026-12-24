// The cable from the card to the screen: how much it carries, how much of that the picture takes, and what another size,
// rate or depth would take. Marks run at the picture's own rate.
import { useEffect, useMemo, useRef, useState } from "react";
import { cableTry, pictureTakes, type CableTry, type Picture, type UnitFacts } from "@rig/core";
import { useFact } from "../../components/sheet";
import { useLoops, type Loop } from "../../motion";

const gb = (n: number) => n.toFixed(1);
const shortGpu = (s: string) => s.replace(/^(NVIDIA|AMD|Intel(\(R\))?) (GeForce |Radeon )?/i, "").replace(/\((R|TM)\)/gi, "").replace(/ Graphics$/i, "").trim();

export function CablePipe({ unit, laptop }: { unit: UnitFacts; laptop: boolean }) {
  const t = useMemo(() => cableTry(unit), [unit]);
  return t ? <Pipe key={`${t.now.w}x${t.now.h}@${t.now.hz}/${t.now.bits}`} unit={unit} t={t} laptop={laptop} /> : null;
}

function Pipe({ unit, t, laptop }: { unit: UnitFacts; t: CableTry; laptop: boolean }) {
  const [p, setP] = useState<Picture>(t.now), ref = useRef<HTMLDivElement>(null), loops = useLoops(ref), run = useRef<Loop | null>(null);
  const takes = useMemo(() => pictureTakes(unit, p), [unit, p]), over = takes > t.room, now = p === t.now;
  const gpu = useFact("display.gpu").text, plug = useFact("display.connector").text;
  useEffect(() => {
    const loop = run.current = loops.add(ref.current!.querySelector("i")!, [{ transform: "translateX(0)" }, { transform: "translateX(40px)" }], 1000);
    return () => { loop.stop(); run.current = null; };
  }, [loops]);
  useEffect(() => run.current?.pace(p.hz / 70), [p.hz]);
  // Back to the very picture the screen has, so it reads as "now" again.
  const set = (more: Partial<Picture>) => setP((was) => { const n = { ...was, ...more }; return (Object.keys(n) as (keyof Picture)[]).every((k) => n[k] === t.now[k]) ? t.now : n; });
  const pick = (label: string, of: readonly { name: string; on: boolean; to: Partial<Picture> }[]) => of.length > 1 && (
    <span className="seg" role="group" aria-label={label}>{of.map((o) => <button key={o.name} type="button" aria-pressed={o.on} onClick={() => set(o.to)}>{o.name}</button>)}</span>
  );
  return (
    <section className={`cable${over ? " is-over" : ""}`} aria-label={laptop ? "Link" : "The cable"}>
      <div className="drv-h"><h3>{laptop ? "Link" : "The cable"}</h3>
        <p aria-live="polite"><b className="num">{gb(takes)}</b> of <span data-fact={now ? "display.carries display.needs" : undefined}>{now && <span className="sr-only">{gb(takes)} Gb/s, </span>}{gb(t.room)} Gb/s</span>{over ? <em>Too much: needs DSC</em> : <>, {gb(t.room - takes)} to spare</>}</p>
      </div>
      <div ref={ref} className="cable-row">
        <span>{gpu ? shortGpu(gpu) : "Graphics"}</span>
        <div className="cable-pipe"><div style={{ transform: `translateY(${((1 - Math.min(1, takes / t.room)) * 100).toFixed(2)}%)` }}><i /></div></div>
        <span>{plug?.replace(/^Built in.*/, "Built in") ?? "Screen"}</span>
      </div>
      <div className="cable-try">
        <span>What if</span>
        {pick("Resolution", t.sizes.map((s) => ({ name: s.name, on: p.w === s.w && p.h === s.h, to: { w: s.w, h: s.h } })))}
        {pick("Refresh rate", t.rates.map((hz) => ({ name: `${hz} Hz`, on: p.hz === hz, to: { hz } })))}
        {pick("Color depth", t.bits.map((bits) => ({ name: `${bits}-bit`, on: p.bits === bits, to: { bits } })))}
      </div>
    </section>
  );
}
