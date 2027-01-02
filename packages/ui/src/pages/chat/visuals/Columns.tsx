// One column a day, or a start of Windows. Only the one to look at first and the two ends are named; the rest read
// under the pointer or the arrow keys. A day with none has no column; one Rig knows nothing of has a faint stub, and
// that's said under the plot.
import type { CSSProperties } from "react";
import { figure, type ColumnsVisual } from "@rig/core";
import { useMarks } from "../../../components/Tip";
import { useTempUnit } from "../../../state";
import { clock, dayName, share } from "./words";

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function Columns({ v }: { v: ColumnsVisual }) {
  const unit = useTempUnit(), n = v.cols.length, last = n - 1;
  const top = Math.max(...v.cols.map((c) => c.v ?? 0));
  const day = (i: number) => dayName(v.cols[i].t);
  const says = (x: number | null) => (x == null ? "Nothing recorded" : x === 0 ? "None" : cap(figure(x, v.unit, unit)));
  const m = useMarks({ n, tip: (i) => ({ title: says(v.cols[i].v), note: v.each === "day" ? day(i) : `${day(i)}, ${clock(v.cols[i].t)}` }) });
  const lead = v.lead == null ? undefined : v.cols[v.lead];
  if (!n) return null;
  // As tall as the lead is as much the answer as the lead.
  const tied = lead?.v != null && v.cols.filter((c) => c.v === lead.v).length > 1;
  return (
    <div className="viz-cols">
      {v.sum != null && <p className="viz-free"><b className="num">{cap(figure(v.sum, v.unit, unit))}</b> in all</p>}
      {/* The label keeps the same place along its own width as its column has along the chart, so it never runs off an end. */}
      {lead?.v != null && !tied && <p className="viz-cols-lead" style={{ "--x": `${((v.lead! + 0.5) / n) * 100}%` } as CSSProperties}><span><b className="num">{says(lead.v)}</b> {day(v.lead!)}</span></p>}
      <div className="viz-plot" role="img" aria-label={v.title} {...m.groupProps}>
        {v.cols.map((c, i) => (
          <span key={i} className={c.v == null ? "is-unknown" : lead?.v != null && c.v === lead.v ? "is-lead" : undefined} {...m.mark(i)}>
            <i style={c.v == null ? undefined : share(c.v, top)} />
          </span>
        ))}
        {m.node}
      </div>
      <p className="lp-ends"><span>{day(0)}</span>{last > 0 && <span>{day(last)}</span>}</p>
      {v.cols.some((c) => c.v == null) && <p className="viz-unknown"><i />Nothing was recorded on these days</p>}
    </div>
  );
}
