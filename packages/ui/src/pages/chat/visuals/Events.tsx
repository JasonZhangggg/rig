// What happened, in order: the app's own timeline rows, with the moment asked about the one blue dot.
import type { EventsVisual } from "@rig/core";
import { Row, Rows } from "../../../components/Rows";
import { dateText } from "../../../dateText";
import { clock } from "./words";

const dayOf = (t: number) => new Date(t).toDateString();

export function Events({ v }: { v: EventsVisual }) {
  const days = new Set([...v.rows.map((r) => r.t), v.span?.from ?? v.rows[0].t].map(dayOf)).size > 1;
  return (
    <div className="viz-events">
      <Rows timeline label={v.title}>
        {v.rows.map((r, i) => (
          <Row key={i} name={r.title} at={new Date(r.t).toISOString()} meta={r.says}
            time={days ? <>{dateText(r.t, { month: "short", day: "numeric" })} <span>{clock(r.t)}</span></> : clock(r.t)}
            title={r.lead ? <b className="viz-moment">{r.title}</b> : r.title}
            tag={r.times && r.times > 1 ? <span className="viz-times">{r.times} times</span> : undefined} />
        ))}
      </Rows>
    </div>
  );
}
