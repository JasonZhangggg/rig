// Then and now: two bars for each kind of use, grey for before and blue for since, on one scale that starts at zero so
// the difference looks as big as it is.
import { figure, type PairsVisual } from "@rig/core";
import { useTempUnit } from "../../../state";
import { share } from "./words";

export function Pairs({ v }: { v: PairsVisual }) {
  const unit = useTempUnit(), top = Math.max(...v.rows.flatMap((r) => [r.was, r.now]));
  const bar = (name: string, x: number, now?: true) => (
    <div className={`bar-row${now ? " is-now" : ""}`}>
      <span>{name}</span>
      <span className="bar"><i style={share(x, top)} /></span>
      <b className="num">{figure(x, v.unit, unit)}</b>
    </div>
  );
  return (
    <ul className="viz-rows viz-pairs">
      {v.rows.map((r, i) => (
        <li key={i}>
          <span className="viz-name">{r.name}</span>
          <div className="bars">{bar(v.was, r.was)}{bar(v.now, r.now, true)}</div>
        </li>
      ))}
    </ul>
  );
}
