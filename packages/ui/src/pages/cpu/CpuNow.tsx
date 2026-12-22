import { useMemo, type CSSProperties } from "react";
import { cpuLive, type Part } from "@rig/core";
import { useApp, useTemp } from "../../state";
import { cpuHotFrom, lastOnly } from "../../heatWords";
import { useTip } from "../../components/Tip";
import { Fold } from "../board/BoardUsage";

const ghz = (mhz: number) => `${(mhz / 1000).toFixed(mhz >= 10000 ? 1 : 2).replace(/0$/, "")} GHz`;

/**
 * The processor as it runs now, above its specs: a cell for each core that fills as the core gets busier, its clock and
 * temperature on a point or a tap, and under them the fastest clock beside the base speed and a line on how the work is
 * spread. Quiet unless a core runs near its limit.
 */
export function CpuNow({ part }: { part: Part }) {
  const { pc } = useApp();
  const live = useMemo(() => cpuLive(pc.readings ?? [], { baseMhz: part.baseMhz }), [pc.readings, part.baseMhz]);
  const t = useTip();
  const temp = useTemp();
  if (!live.cores.length) return null;
  const from = cpuHotFrom(pc);
  const isHot = (c: (typeof live.cores)[number]) => c.temp !== undefined && c.temp >= from;
  const warm = live.cores.filter(isHot);
  const busiest = Math.max(...live.cores.map((c) => c.load ?? 0));
  const count = warm.length
    ? <span className="bu-count is-warm">{warm.length === 1 ? `${warm[0].label} near its limit` : `${warm.length} cores near their limit`}</span>
    : <span className="num bu-count">Busiest {busiest}%{lastOnly(pc) && " at the last reading"}</span>;
  return (
    <ul className="bu-groups" aria-label={lastOnly(pc) ? "Processor at the last reading" : "Processor now"}>
      <Fold id="cpu-now" title="Cores" count={count} cells={
        <div className="bu-cells cpu-cores">
          {live.cores.map((c) => {
            const words = [c.load !== null ? `${c.load}% busy` : null, c.mhz ? ghz(c.mhz) : null, c.temp !== undefined ? temp(c.temp) : null].filter(Boolean).join(", ");
            const tip = t.on({ title: c.label, rows: [
              ...(c.load !== null ? [{ name: "Busy", value: `${c.load}%` }] : []),
              ...(c.mhz ? [{ name: "Clock", value: ghz(c.mhz) }] : []),
              ...(c.temp !== undefined ? [{ name: "Temperature", value: temp(c.temp) }] : []),
            ] });
            return (
              <span key={c.label} tabIndex={0} className={`bu-cell is-static cpu-core${isHot(c) ? " is-warm" : ""}`} style={{ "--load": `${c.load ?? 0}%` } as CSSProperties}
                aria-label={`${c.label}: ${words}`} {...tip}>
                {c.short}
              </span>
            );
          })}
          {t.node}
        </div>
      } checks={(live.mhz || live.spread) && (
        <>
          {live.mhz && <p className="bu-note">Fastest core at <b className="num">{ghz(live.mhz)}</b>{live.baseMhz ? ` (base speed ${ghz(live.baseMhz)}).` : "."}</p>}
          {live.spread && <p className="bu-note">{live.spread}</p>}
        </>
      )} />
    </ul>
  );
}
