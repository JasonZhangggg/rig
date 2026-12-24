import type { CSSProperties } from "react";
import { coresIn, formatTemp, kbWords, type Die, type DieCluster, type DieCore, type DieGroup } from "@rig/core";
import { useTempUnit } from "../../state";
import { useMarks } from "../../components/Tip";

const ghz = (mhz: number) => (mhz / 1000).toFixed(2);
/** Past this many cores a cell keeps its name and its bar, and the rest is on a point. */
const MANY = 32;

/** What a core is doing, in words: "80% busy, 5.1 GHz, 44°C". */
const words = (c: DieCore, temp: (v: number) => string) => [c.load !== undefined && `${c.load}% busy`, c.mhz && `${ghz(c.mhz)} GHz`, c.temp !== undefined && temp(c.temp)].filter(Boolean).join(", ");

/**
 * The processor as its cores sit: a cell a core with its clock, heat and load, small cores inside the L2 they share, and
 * the L3 as a bar under every core that shares it. AMD's groups of cores each get a well of their own. The busiest
 * core's bar is the one blue. The whole map is one Tab stop; the arrow keys step through the cores.
 */
export function DieMap({ die, hot = Infinity, last }: { die: Die; /** °C a core counts as near its limit from. */ hot?: number; /** Readings have stopped: these are the last ones. */ last?: boolean }) {
  const unit = useTempUnit();
  const groups = [...die.groups, ...(die.apart ? [die.apart] : [])];
  const cores = coresIn(die);
  const many = cores.length > MANY;
  const deg = (v: number) => formatTemp(v, unit, { mark: "degree" }), temp = (v: number) => formatTemp(v, unit);
  const isHot = (c: DieCore) => c.temp !== undefined && c.temp >= hot;
  const l2Of = new Map(groups.flatMap((g) => g.clusters.flatMap((cl) => cl.cores.map((c) => [c, cl.l2Kb] as const))));
  const m = useMarks({ n: cores.length, tip: (i) => {
    const c = cores[i], shared = l2Of.get(c), l2 = shared ?? c.l2Kb;
    return { title: c.label, rows: [
      ...(c.mhz ? [{ name: "Clock", value: `${ghz(c.mhz)} GHz` }] : []),
      ...(c.load !== undefined ? [{ name: "Busy", value: `${c.load}%` }] : []),
      ...(c.temp !== undefined ? [{ name: "Temperature", value: temp(c.temp) }] : []),
      ...(l2 ? [{ name: shared ? "L2, shared" : "L2", value: kbWords(l2) }] : []),
      ...(c.threads ? [{ name: "Threads", value: String(c.threads) }] : []),
    ], ...(c.rank === 1 && cores.some((x) => (x.rank ?? 1) > 1) ? { note: "One of the cores the maker found reaches the highest clocks." } : {}) };
  } });

  const cell = (c: DieCore, small?: boolean) => {
    const said = words(c, temp);
    return (
      <li key={c.label} className={`die-core${c === die.busiest ? " is-top" : ""}${isHot(c) ? " is-hot" : ""}`} aria-label={said ? `${c.label}: ${said}` : c.label} {...m.mark(cores.indexOf(c))}>
        <span className="die-line"><i>{!small && !many && /^\d/.test(c.short) ? c.label : c.short}</i>{!small && c.temp !== undefined && <em className="num">{deg(c.temp)}</em>}</span>
        {!many && (c.mhz ? <b className="num">{ghz(c.mhz)}{!small && <small> GHz</small>}</b> : c.load !== undefined && <b className="num">{c.load}%</b>)}
        {!many && !small && (c.l2Kb || (c.mhz && c.load !== undefined)) && (
          <span className="die-line">{c.l2Kb ? <i>L2 {kbWords(c.l2Kb)}</i> : <i />}{c.mhz && c.load !== undefined && <em className="num">{c.load}%</em>}</span>
        )}
        {c.load !== undefined && <u aria-hidden="true" style={{ transform: `scaleX(${c.load / 100})` }} />}
      </li>
    );
  };
  const cluster = (cl: DieCluster) => (
    <li key={cl.cores[0].label} className="die-cluster">
      <ul style={{ "--n": cl.cores.length } as CSSProperties}>{cl.cores.map((c) => cell(c, true))}</ul>
      <p className="die-cache"><b>L2</b><span>{kbWords(cl.l2Kb)}, shared by {cl.cores.length}</span></p>
    </li>
  );
  const well = (g: DieGroup, i: number) => {
    const n = g.cores.length + g.clusters.reduce((x, c) => x + c.cores.length, 0), apart = g === die.apart;
    return (
      <section key={i} className={`die-well${apart ? " is-apart" : ""}`} aria-label={g.name ?? (apart ? "Cores of their own" : undefined)}>
        {g.name && <p className="die-name"><b>{g.name}</b>{g.temp !== undefined && <span className="num">{deg(g.temp)}</span>}</p>}
        {g.cores.length > 0 && <ul className={`die-cores${many ? " is-many" : g.cores.length >= 12 ? " is-six" : ""}`}>{g.cores.map((c) => cell(c))}</ul>}
        {g.clusters.length > 0 && <ul className="die-clusters">{g.clusters.map(cluster)}</ul>}
        {g.l3Kb && <p className="die-cache is-l3"><b>L3</b><span>{kbWords(g.l3Kb)}{g.vCacheKb ? `, ${kbWords(g.vCacheKb)} of it V-Cache` : ""}, shared by {n === cores.length && !die.apart ? "every core" : `${n} cores`}</span></p>}
        {apart && <p className="die-apart">Outside the L3. They run light work while the rest sleeps.</p>}
      </section>
    );
  };
  return <div className="die" role="group" aria-label={last ? "Cores at the last reading" : "Cores now"} {...m.groupProps}>{groups.map(well)}{m.node}</div>;
}
