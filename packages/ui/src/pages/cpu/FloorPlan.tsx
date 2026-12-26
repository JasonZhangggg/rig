// The processor as its floor plan: its cores around the cache they share, each lit by the work it does, with memory and
// the PCI Express lanes at its edge. It's drawn from what the processor and Windows report (cpuDie.ts), not to scale.
import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { builtIn, coresIn, formatTemp, kbWords, unitsOf, type Die, type DieCluster, type DieCore, type DieGroup } from "@rig/core";
import type { PlaceState } from "../../components/sheet";
import { useFact } from "../../components/sheet";
import { useTip, type TipContent } from "../../components/Tip";
import { whileSeen } from "../../motion";
import { useAppSelector, useTempUnit } from "../../state";

const ghz = (mhz: number) => (mhz / 1000).toFixed(2);
/** Past these many cores a cell says less: no cache and heat, then only its name. The rest is on a point and in its place. */
const SOME = 16, MANY = 32;
/** How many cores stand in a row: half of a few, so there's a row on each side of the cache, else as many as leave no row short. */
const across = (n: number) => (n <= 3 ? n : n <= 10 ? Math.ceil(n / 2) : [8, 7, 6, 5].find((c) => n % c === 0) ?? 8);

/** What a core is doing, in words: "Core 3, 80% busy, 5.10 GHz, 44°C". */
const said = (c: DieCore, temp: (v: number) => string) => [c.label, c.load !== undefined && `${c.load}% busy`, c.mhz && `${ghz(c.mhz)} GHz`, c.temp !== undefined && temp(c.temp)].filter(Boolean).join(", ");

/** Lets what's in `box` fade and slide while it's on screen, in a window that shows, with motion on. */
export function useMoves(box: React.RefObject<HTMLElement>) {
  useEffect(() => { const el = box.current; return el ? whileSeen(el, (on) => { el.toggleAttribute("data-moves", on); }) : undefined; }, [box]);
}

export function FloorPlan({ die, hot = Infinity, last, place, core, onCore }: {
  die: Die;
  /** °C a core counts as near its limit from. */ hot?: number;
  /** Readings have stopped: these are the last ones, and no core is lit. */ last?: boolean;
  place: PlaceState;
  /** The picked core, by its label. */ core?: string; onCore: (label: string) => void;
}) {
  const unit = useTempUnit(), tip = useTip(), box = useRef<HTMLDivElement>(null);
  const cores = coresIn(die), few = cores.length <= SOME, many = cores.length > MANY;
  const temp = (v: number) => formatTemp(v, unit), deg = (v: number) => formatTemp(v, unit, { mark: "degree" });
  const l2Of = useMemo(() => new Map([...die.groups, ...(die.apart ? [die.apart] : [])].flatMap((g) => g.clusters.flatMap((cl) => cl.cores.map((c) => [c.label, cl.l2Kb] as const)))), [die]);
  const ranked = cores.some((c) => (c.rank ?? 1) > 1);
  const about = (c: DieCore): TipContent => {
    const shared = l2Of.get(c.label), l2 = shared ?? c.l2Kb, row = (name: string, value: string | false | undefined) => (value ? [{ name, value }] : []);
    return { title: c.label, rows: [...row("Clock", c.mhz && `${ghz(c.mhz)} GHz` || undefined), ...row("Busy", c.load !== undefined && `${c.load}%`), ...row("Temperature", c.temp !== undefined && temp(c.temp)), ...row(shared ? "L2, shared" : "L2", l2 ? kbWords(l2) : undefined), ...row("Threads", c.threads ? String(c.threads) : undefined)],
      ...(ranked && c.rank === 1 ? { note: "One of its best cores." } : {}) };
  };
  // One Tab stop: the arrow keys go from box to box, in the order they're read.
  const [at, setAt] = useState(core);
  const stops = () => [...box.current!.querySelectorAll<HTMLButtonElement>("button")];
  useEffect(() => { const all = stops(), on = all.find((b) => b.dataset.box === at) ?? all.find((b) => b.getAttribute("aria-pressed") === "true") ?? all[0]; for (const b of all) b.tabIndex = b === on ? 0 : -1; });
  const key = (e: KeyboardEvent) => {
    const all = stops(), i = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (i < 0 || to === undefined || !all[to]) return;
    e.preventDefault();
    setAt(all[to].dataset.box);
    all[to].focus();
  };
  const point = (e: PointerEvent) => {
    // A big cell says it all itself.
    const el = e.pointerType !== "touch" && e.target instanceof Element ? e.target.closest<HTMLElement>(few ? ".die-cluster [data-core]" : "[data-core]") : null, c = el && cores.find((x) => x.label === el.dataset.core);
    if (el && c) tip.show(el, about(c)); else tip.hide();
  };

  const cell = (c: DieCore, small?: boolean) => (
    <CoreCell key={c.label} label={c.label} words={said(c, temp)} pressed={place.at === "cores" && core === c.label} load={last ? undefined : c.load} onPick={onCore} hot={c.temp !== undefined && c.temp >= hot}
      top={!small && !many && /^\d/.test(c.short) ? `Core ${c.short}` : c.short} heat={few && !small && c.temp !== undefined ? deg(c.temp) : undefined}
      figure={many ? undefined : c.mhz ? ghz(c.mhz) : c.load !== undefined ? `${c.load}%` : undefined} unit={!small && !!c.mhz}
      foot={few && !small && (c.l2Kb || (c.mhz && c.load !== undefined)) ? [c.l2Kb ? `L2 ${kbWords(c.l2Kb)}` : "", c.mhz && c.load !== undefined ? `${c.load}%` : ""] : undefined} />
  );
  const cluster = (cl: DieCluster) => (
    <div key={cl.cores[0].label} className="die-cluster">
      <div className="die-cores">{cl.cores.map((c) => cell(c, true))}</div>
      <p><b>L2</b> {kbWords(cl.l2Kb)}</p>
    </div>
  );
  const part = (id: string, name: string, onto: string, body: ReactNode) => (
    <button key={id} type="button" className="die-part" data-box={id} aria-pressed={place.at === onto} onClick={() => place.pick(onto)}><b>{name}</b>{body}</button>
  );
  const slab = (g: DieGroup, i: number) => {
    const n = g.cores.length + g.clusters.reduce((x, c) => x + c.cores.length, 0), cols = across(g.cores.length), rows = Math.ceil(g.cores.length / cols);
    // The cache runs between two halves of alike cores, and between the big ones and the small.
    const upper = g.clusters.length ? g.cores : g.cores.slice(0, rows > 1 ? Math.ceil(rows / 2) * cols : undefined), lower = g.cores.slice(upper.length);
    const row = (cs: DieCore[]) => cs.length > 0 && <div className="die-cores" style={{ "--n": cols } as React.CSSProperties}>{cs.map((c) => cell(c))}</div>;
    const l3 = g.l3Kb && part(`l3-${i}`, many ? "L3" : "L3 cache", "memory", <span>{kbWords(g.l3Kb)}{many ? "" : g.vCacheKb ? `, ${kbWords(g.vCacheKb)} of it V-Cache` : `, shared by ${n === cores.length && !die.apart ? "every core" : `${n} cores`}`}</span>);
    return (
      <div key={i} className="die-slab" role={g.name ? "group" : undefined} aria-label={g.name}>
        {g.name && <p className="die-name"><b>{g.name}</b>{g.temp !== undefined && <span>{deg(g.temp)}</span>}</p>}
        {row(upper)}{l3}{row(lower)}
        {g.clusters.length > 0 && <div className="die-clusters" data-n={Math.min(4, g.clusters.length)}>{g.clusters.map(cluster)}</div>}
      </div>
    );
  };

  const edge = useEdge(), graphics = useGraphics();
  const several = die.groups.length > 1;
  return (
    <div ref={box} className={`die${last ? " is-still" : ""}`} data-size={few ? "few" : many ? "many" : "some"} data-kind={edge.apart ? "chiplets" : "one"} role="group" aria-label={last ? "Floor plan, at the last reading" : "Floor plan"} onKeyDown={key} onPointerOver={point} onPointerLeave={tip.hide}>
      {graphics && <div className="die-side is-left">{part("gfx", "Graphics", "chip", <span>{graphics}</span>)}</div>}
      <div className={`die-mid${several ? " is-several" : ""}`}>{die.groups.map(slab)}</div>
      {(edge.memory || edge.lanes || die.apart) && (
        <div className="die-side">
          {edge.apart && <p className="die-name"><b>I/O die</b></p>}
          {edge.memory && part("mem", "Memory", "memory", <><strong>{edge.memory}</strong>{edge.runs && <span>runs at {edge.runs}</span>}<i className="die-pins" style={{ "--n": 14 } as React.CSSProperties} /></>)}
          {edge.lanes && part("pcie", `PCI Express${edge.gen ? ` ${edge.gen}` : ""}`, "memory", <><strong>{edge.lanes} lanes</strong><i className="die-pins" style={{ "--n": Math.min(28, edge.lanes) } as React.CSSProperties} /></>)}
          {die.apart && <div className="die-slab is-apart" role="group" aria-label="Low power cores">{die.apart.clusters.map(cluster)}{die.apart.cores.length > 0 && <div className="die-cores">{die.apart.cores.map((c) => cell(c, true))}</div>}</div>}
        </div>
      )}
      {tip.node}
    </div>
  );
}

/** One core. Its light is an overlay, so work changes one opacity; under 3% of change isn't worth a fade. */
const CoreCell = memo(function CoreCell({ label, words, pressed, load, onPick, hot, top, heat, figure, unit, foot }: {
  label: string; words: string; pressed: boolean; load?: number; onPick: (label: string) => void; hot: boolean; top: string; heat?: string; figure?: string; unit?: boolean; foot?: [string, string];
}) {
  const lit = useRef(load);
  if (load === undefined || lit.current === undefined || Math.abs(load - lit.current) >= 3) lit.current = load;
  return (
    <button type="button" className={`die-core${hot ? " is-hot" : ""}`} data-core={label} data-box={label} aria-pressed={pressed} aria-label={words} onClick={() => onPick(label)}>
      <i className="die-lit" style={{ opacity: lit.current === undefined ? 0 : Number((0.03 + (Math.min(100, lit.current) / 100) * 0.97).toFixed(2)) }} />
      <span className="die-line"><b>{top}</b>{heat && <em>{heat}</em>}</span>
      {figure && <strong>{figure}{unit && <small> GHz</small>}</strong>}
      {foot && <span className="die-line"><i>{foot[0]}</i><i>{foot[1]}</i></span>}
    </button>
  );
}, (a, b) => a.words === b.words && a.pressed === b.pressed && a.load === b.load && a.onPick === b.onPick && a.hot === b.hot && a.top === b.top && a.heat === b.heat && a.figure === b.figure && a.foot?.join() === b.foot?.join());

/** What stands at its edge: the memory it's made for and what that runs at here, and its lanes. On AMD's desktop chips they're on a die of their own. */
function useEdge(): { memory?: string; runs?: string; gen?: string; lanes?: number; apart: boolean } {
  const made = useFact("cpu.memory").text, pcie = useFact("cpu.pcie").text, dies = useFact("cpu.dieSize").text;
  const now = useAppSelector((c) => { const f = unitsOf(c.pc.units, "ram").find((u) => u.kind === "all")?.facts; return typeof f?.["ram.type"] === "string" ? { type: f["ram.type"], speed: typeof f["ram.speed"] === "number" ? f["ram.speed"] : undefined } : undefined; }, (a, b) => a?.type === b?.type && a?.speed === b?.speed);
  const kinds = made?.replace(/ \(.*\)$/, "").split(", ") ?? [], kind = kinds.find((k) => now && k.replace(/^(LPDDR\d)X?/i, "$1").startsWith(`${now.type.replace(/X$/i, "")}-`)) ?? kinds[0];
  const lanes = Number(/(\d+) lanes/.exec(pcie ?? "")?.[1]);
  return { memory: kind, runs: now?.speed && kind && !kind.endsWith(`-${now.speed}`) ? String(now.speed) : undefined, gen: /PCIe (\d\.\d)/.exec(pcie ?? "")?.[1], ...(lanes ? { lanes } : {}), apart: /I\/O die/.test(dies ?? "") };
}
/** The graphics built in, where Windows lists them. */
const useGraphics = () => useAppSelector((c) => unitsOf(c.pc.units, "gpu").find(builtIn)?.name.replace(/\((R|TM)\)/gi, "").replace(/^(Intel|AMD) /, ""), Object.is);
