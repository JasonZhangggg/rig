// Look C: what it was sold as against what it does, a row for each thing worth comparing, then the sticks against each other.
import type { ReactNode } from "react";
import { ratingWords } from "@rig/core";
import { PartSheet, type SheetProps } from "../../components/sheet";
import { channelRate, firstWait, gb, over, pairsOf, useMemoryFacts } from "./memory-facts";

const None = ({ say = "–" }: { say?: string }) => <span className="none">{say}</span>;

export function MemoryCompare(props: SheetProps) {
  const m = useMemoryFacts(props), r = m.rated, p = m.promised, now = m.now, pairs = pairsOf(m.slots);
  const best = m.timings?.best, cpu = !!p;
  const by = r ? (r.by === "its part number" ? "by the part number" : "by the sticks' list") : "";
  const says = now && r ? Math.round((now / r.mts - 1) * 100) : undefined;
  // A clock has no comma, and a half only where it runs at one.
  const num = (n: number, d: number) => (d ? n.toFixed(d) : String(n));
  const line = (name: string, unit: string, of: (mts: number) => number, d: number) => (
    <tr key={name}><th scope="row">{name}<small>{unit}</small></th><td>{r ? num(of(r.mts), d) : <None />}</td>{cpu && <td>{num(of(p), d)}</td>}<td className="now">{now ? num(of(now), d) : <None />}</td><td className="say">{now && r ? (now === r.mts ? "Same" : `${over(of(now), of(r.mts))} ${unit}`) : ""}</td></tr>
  );
  const room = [["In use", m.used, m.total], ["Committed", m.committed, m.promise], ["Page file", m.page, m.pageSize.now]] as const;
  return (
    <PartSheet {...props}>
      <div className="om oc">
        <table className="oc-t" aria-label="Rated against now">
          <colgroup><col className="n" />{Array.from({ length: cpu ? 3 : 2 }, (_, i) => <col key={i} />)}<col className="s" /></colgroup>
          <thead><tr><th scope="col">Speed</th><th scope="col">Rated<small>{by}</small></th>{cpu && <th scope="col">Processor<small>promises, looked up</small></th>}<th scope="col" className="now">Now<small>read from the PC</small></th><th scope="col" className="say">Against rated</th></tr></thead>
          <tbody>
            <tr className="lead"><th scope="row">Data rate<small>MT/s</small></th><td>{r?.mts ?? <None say="Unknown" />}</td>{cpu && <td>{p}</td>}<td className="now">{now ?? <None />}</td><td className="say">{says !== undefined && r && now ? <><b>{now === r.mts ? "Same" : `${over(now, r.mts)} MT/s`}</b><span>{m.overclocked ? `Overclocked ${says}%` : best ? `${best.name} is off` : "As rated"}</span></> : null}</td></tr>
            {line("Clock", "MHz", (n) => n / 2, 0)}
            {line("One channel", "GB/s", channelRate, 1)}
            <tr><th scope="row">CAS<small>ticks</small></th><td>{r?.cl ?? <None />}</td>{cpu && <td><None /></td>}<td><None say="Not read" /></td><td className="say" /></tr>
            <tr><th scope="row">Real wait<small>ns</small></th><td>{r?.cl ? gb(firstWait(r.cl, r.mts)) : <None />}</td>{cpu && <td><None /></td>}<td><None say="Not read" /></td><td className="say" /></tr>
          </tbody>
          <thead className="more"><tr><th scope="col">Room</th><th scope="col">At most</th>{cpu && <th scope="col">Highest seen</th>}<th scope="col" className="now">Now</th><th scope="col" className="say">Of the most</th></tr></thead>
          <tbody>
            {room.filter(([, l]) => l.now !== undefined).map(([name, l, most]) => (
              <tr key={name}><th scope="row">{name}<small>GB</small></th><td>{gb(most, 0)}</td>{cpu && <td>{gb(l.high)}</td>}<td className="now">{gb(l.now)}</td><td className="say">{most ? <span className="oc-share"><i aria-hidden="true"><b style={{ width: `${Math.min(100, (l.now! / most) * 100)}%` }} /></i>{Math.round((l.now! / most) * 100)}%</span> : null}</td></tr>
            ))}
          </tbody>
        </table>
        {pairs.length > 0 && (
          <table className="oc-t is-pairs" aria-label="The sticks against each other">
            <thead><tr><th scope="col">Sticks</th>{pairs.map((x) => <th key={x.name} scope="col">{x.name}</th>)}{pairs.length > 1 && <th scope="col" className="say">Alike</th>}</tr></thead>
            <tbody>
              {([["Part number", (s) => s.partNumber], ["Size", (s) => s.mb && `${s.mb / 1024} GB`], ["Maker", (s) => s.maker], ["Rated", (s) => s.rated && ratingWords(s.rated)], ["Runs at", (s) => s.now && String(s.now)]] as [string, (s: (typeof pairs)[number]["of"]) => ReactNode][]).map(([name, of]) => {
                const cells = pairs.map((x) => of(x.of)), alike = new Set(cells).size === 1;
                return <tr key={name}><th scope="row">{name}</th>{cells.map((c, i) => <td key={i}>{c || <None />}</td>)}{pairs.length > 1 && <td className={`say${alike ? "" : " look"}`}>{alike ? "Same" : "Different"}</td>}</tr>;
              })}
            </tbody>
          </table>
        )}
      </div>
    </PartSheet>
  );
}
