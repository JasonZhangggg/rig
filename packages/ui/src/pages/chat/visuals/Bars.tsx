// One bar a row, the answer's in blue. Against a limit, the whole track is the way to it: a bar that fills it is there.
import { figure, type BarsVisual } from "@rig/core";
import { useTempUnit } from "../../../state";
import { share } from "./words";

export function Bars({ v }: { v: BarsVisual }) {
  const unit = useTempUnit(), [first] = v.rows, top = Math.max(...v.rows.map((r) => r.v));
  // One limit for every row is named once, over the end of the tracks; limits of their own stand in each row.
  const shared = first?.of != null && v.rows.every((r) => r.of === first.of && r.guess === first.guess) ? first : undefined;
  const own = !shared && v.rows.some((r) => r.of != null);
  return (
    <ul className={`viz-rows viz-bars${own ? " has-limits" : ""}`}>
      {shared && <li className="viz-limit" aria-hidden="true"><span>{shared.guess ? `Usual limit, about ${figure(shared.of!, v.unit, unit)}` : `${figure(shared.of!, v.unit, unit)} limit`}</span></li>}
      {v.rows.map((r, i) => (
        <li key={i} className={r.look ? "is-look" : r.lead ? "is-lead" : undefined}>
          <span className="viz-name">
            {r.name}
            {(r.usual != null || r.says) && <small>{[r.usual != null && `${figure(r.usual, v.unit, unit)} typical`, r.says].filter(Boolean).join(", ")}</small>}
          </span>
          <span className="bar"><i style={share(r.v, r.of ?? top)} /></span>
          <span className="viz-val"><b className="num">{figure(r.v, v.unit, unit)}</b>{own && r.of != null && <small>of {r.guess && "about "}{figure(r.of, v.unit, unit)}</small>}</span>
        </li>
      ))}
    </ul>
  );
}
