// Readings over time: one blue line the answer is about, a grey one beside it, and its highest named on the chart.
import { useMemo } from "react";
import { figure, type HistoryKey, type HistoryPoint, type LinesVisual } from "@rig/core";
import { LineChart } from "../../../chart";
import { useTempUnit } from "../../../state";
import { clock, when } from "./words";

/** The chart draws history points, so each line takes one of their readings as its column. The lead takes the one drawn in blue. */
const COLUMNS: readonly HistoryKey[] = ["cpu", "drive", "board", "mem"];
const LEAD: HistoryKey = "gpu";

export function Lines({ v }: { v: LinesVisual }) {
  const unit = useTempUnit();
  const { points, series } = useMemo(() => {
    let k = 0;
    const cols = v.lines.map((l) => (l.lead ? LEAD : COLUMNS[k++ % COLUMNS.length]));
    return {
      points: v.points.map(([t, ...xs]): HistoryPoint => ({ t, cpu: null, gpu: null, busy: false, ...Object.fromEntries(cols.map((c, i) => [c, xs[i] ?? null])) })),
      // The lead is drawn last, over the others.
      series: v.lines.map((l, i) => ({ key: cols[i], cls: l.lead ? "gpu" : "cpu", name: l.name })).sort((a, b) => Number(a.key === LEAD) - Number(b.key === LEAD)),
    };
  }, [v]);
  const limit = v.limit && { v: v.limit.v, label: v.limit.guess ? `Usual limit, about ${figure(v.limit.v, v.unit, unit)}` : `${figure(v.limit.v, v.unit, unit)} limit` };
  return (
    <>
      <ul className="viz-keys">
        {[...v.lines].reverse().map((l) => {
          const i = v.lines.indexOf(l), from = v.spans?.[i];
          return (
            <li key={l.name}>
              <i className={l.lead ? "lg-gpu" : "lg-cpu"} />
              <span>{l.name}{from && <small>{when(from)}</small>}</span>
              {l.high != null && <span className="viz-fig"><b className="num">{figure(l.high, v.unit, unit)}</b> highest</span>}
            </li>
          );
        })}
      </ul>
      <LineChart points={points} series={series} unit={v.unit} limit={limit} h={200} spot={v.peak} elapsed={v.elapsed} label={v.title}
        marks={v.marks?.map((m, i) => ({ t: m.t, n: i + 1 }))} />
      {(v.marks?.length || v.gaps?.length) && (
        <ul className="viz-marks">
          {v.marks?.map((m, i) => <li key={i}><b className="num">{i + 1}</b>{m.label}<span>{clock(m.t)}</span></li>)}
          {v.gaps?.map((g) => <li key={g.from} className="is-gap">Rig wasn't recording {when(g)}</li>)}
        </ul>
      )}
    </>
  );
}
