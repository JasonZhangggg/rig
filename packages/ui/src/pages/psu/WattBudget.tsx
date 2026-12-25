// A budget of watts: its label with the one figure Rig can't read left blank, and beside it what the parts take of it at
// their limits, filled by what they take now. One line is what the maker asks for, one what short peaks need.
import { useRef, useState, type CSSProperties } from "react";
import { REST_WATTS } from "@rig/core";
import { useTip } from "../../components/Tip";
import type { Supply } from "./useSupply";

const SIZES = [450, 550, 650, 750, 850, 1000, 1200, 1600];
const LEAST = 200, MOST = 2500;
const w = (n: number) => Math.round(n).toLocaleString("en-US");

export function WattBudget({ s, model, gives }: { s: Supply; /** Its name, on its label. */ model?: string; /** What it says it gives now, for one that reports. */ gives?: number }) {
  return <div className="watts"><Label s={s} model={model} />{s.need ? <Budget s={s} gives={gives} /> : <section className="budget" aria-label="What it has to stand"><Figures s={s} gives={gives} />{s.coming && <div className="budget-draw is-coming" aria-hidden="true" />}</section>}</div>;
}

function Label({ s, model }: { s: Supply; model?: string }) {
  // What's being typed, until it's a wattage a supply can have.
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? (s.watts ? String(s.watts) : ""), wrong = typed !== null && typed !== "" && !(Number(typed) >= LEAST && Number(typed) <= MOST);
  const type = (v: string) => { const only = v.replace(/\D/g, ""), n = Number(only); setTyped(only); if (!only) s.set(undefined); else if (n >= LEAST && n <= MOST) s.set(n); };
  const near = s.need?.asked?.watts ?? s.need?.need?.peak ?? 650, at = Math.max(0, Math.min(SIZES.length - 5, SIZES.findIndex((x) => x >= near) - 2));
  return (
    <form className={`watt-label${text ? " has" : ""}`} onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}>
      <label htmlFor="watt-in">{model ?? "Watts on its label"}</label>
      <div className="watt-in">
        <input id="watt-in" inputMode="numeric" autoComplete="off" maxLength={4} placeholder="?" aria-label="Watts on its label" aria-invalid={wrong || undefined} aria-describedby={wrong ? "watt-hint" : undefined} style={{ "--n": Math.max(text.length, 1) } as CSSProperties}
          value={text} onChange={(e) => type(e.target.value)} onBlur={() => setTyped(null)} /><b aria-hidden="true">W</b>
        {wrong && <small id="watt-hint">200 to 2,500 W</small>}
      </div>
      <div className="watt-sizes" role="group" aria-label="Common sizes">
        {SIZES.slice(at, at + 5).map((n) => <button key={n} type="button" aria-pressed={s.watts === n} onClick={() => { setTyped(null); s.set(n); }}>{n}</button>)}
      </div>
    </form>
  );
}

/** What's read now, what the parts can take together and what's left. "?" where Rig hasn't read enough to say. */
function Figures({ s, gives }: { s: Supply; gives?: number }) {
  const tip = useTip(), read = (s.now.cpu ?? 0) + (s.now.card ?? 0), load = s.need?.need?.load, room = s.watts && load ? s.watts - load : null;
  return (
    <>
      <dl className="lp-figs">
      <div {...tip.on({ title: gives === undefined ? "Processor and card now" : "It says it gives", note: gives === undefined ? "Nothing reads the rest of the PC." : "By its own USB cable." })}><dt>{gives === undefined ? "Read now" : "Gives now"}</dt><dd>{gives === undefined && !read ? "?" : <>{w(gives ?? read)}<small>W</small></>}</dd></div>
      <div><dt>Full load</dt><dd>{load ? <>{w(load)}<small>W</small></> : "?"}</dd></div>
      <div className={room !== null && (s.fit === "tight" || s.fit === "small") ? "is-look" : undefined}><dt>{room !== null && room < 0 ? "Short by" : "Room"}</dt><dd>{room === null ? "?" : <>{w(Math.abs(room))}<small>W</small></>}</dd></div>
    </dl>
      {tip.node}
    </>
  );
}

function Budget({ s, gives }: { s: Supply; gives?: number }) {
  const { cpu, card, need, asked } = s.need!, tip = useTip(), bar = useRef<HTMLDivElement>(null);
  const load = need?.load ?? cpu + REST_WATTS, max = Math.max(load, need?.peak ?? 0, asked?.watts ?? 0) * 1.25;
  const x = (n: number) => (Math.min(n, max) / max) * 100, room = s.watts ? s.watts - load : 0;
  const parts = [
    { id: "cpu", name: "Processor", watts: cpu, now: s.now.cpu, note: "The most it may draw for a while" },
    ...(card ? [{ id: "card", name: "Graphics card", watts: card, now: s.now.card, note: "Its power limit as it's set" }] : []),
    { id: "rest", name: "Rest", watts: REST_WATTS, now: undefined, note: "Board, drives and fans. An allowance, not a reading." },
  ];
  // Two lines close together put their words either side.
  const marks = [...(need ? [{ id: "peak", at: need.peak, name: "Short peaks", note: "A card can triple its watts for a tenth of a millisecond. A supply this big stands it." }] : []), ...(asked ? [{ id: "asked", at: asked.watts, name: `${asked.by} asks`, note: `The whole PC's supply ${asked.by} asks for with this card` }] : [])].sort((a, b) => a.at - b.at);
  let from = 0;
  return (
    <section className="budget" aria-label="What it has to stand">
      <Figures s={s} gives={gives} />
      <div className="budget-draw">
        <i className="budget-room" style={{ left: `${x(load)}%`, width: `${100 - x(load)}%`, transform: `scaleX(${room > 0 ? (x(s.watts!) - x(load)) / (100 - x(load)) : 0})` }} aria-hidden="true" />
        <div ref={bar} className="budget-bar">
          {parts.map((p) => { const left = x(from); from += p.watts; return (
            <div key={p.id} className={p.id === "rest" ? "rest-of-it" : `is-${p.id}`} style={{ left: `${left}%`, width: `calc(${x(p.watts)}% - 2px)` }} tabIndex={0} role="img" aria-label={`${p.name}, ${p.watts} W${p.now === undefined ? "" : `, ${w(p.now)} W now`}. ${p.note}`} {...tip.on({ title: `${p.name}, ${p.watts} W`, note: p.note })}>
              {p.now !== undefined && <i style={{ transform: `scaleX(${Math.min(1, p.now / p.watts).toFixed(3)})` }} />}
              <span><s data-short={p.id === "cpu" ? "CPU" : p.name}>{p.name}</s><b>{p.watts} W</b>{p.now !== undefined && <em>{w(p.now)} W now</em>}</span>
            </div>
          ); })}
        </div>
        {marks.map((m, i) => <div key={m.id} className={`budget-mark ${i < marks.length - 1 ? "is-before" : "is-after"}`} style={{ left: `${x(m.at)}%` }} tabIndex={0} role="img" aria-label={`${m.name}, ${m.at} W. ${m.note}`} {...tip.on({ title: `${m.name}, ${w(m.at)} W`, note: m.note }, "below")}><span>{m.name}<b>{w(m.at)}</b></span></div>)}
        {s.watts !== undefined && <div className="budget-mine" style={{ transform: `translateX(${x(s.watts)}%)` }} aria-hidden="true"><span>{w(s.watts)} W</span></div>}
      </div>
      {tip.node}
    </section>
  );
}
