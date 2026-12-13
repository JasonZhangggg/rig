import { useMemo } from "react";
import { fanCurve, fansNow, type FanCurve } from "@rig/core";
import { useApp, useHistory, useTemp } from "../../state";
import { useBoardShape } from "../board/boardStage";

const rpm = (n: number) => `${n.toLocaleString("en-US")} rpm`;

/**
 * Every fan as it spins now, one line each: the header it's on where the board names it, its speed, and a thin bar of
 * how near its top speed it runs. Under them, how the fans answered the processor's heat over the last day, as a small
 * curve and one sentence.
 */
export function FansNow() {
  const { pc } = useApp();
  const board = useBoardShape();
  const headers = useMemo(() => board.items.filter((i) => i.kind === "fan"), [board]);
  const fans = useMemo(() => fansNow(pc.readings ?? [], headers), [pc.readings, headers]);
  const history = useHistory("24h");
  const curve = useMemo(() => (history ? fanCurve(history) : undefined), [history]);
  if (!fans.length) return null;
  const unnamed = headers.length > 0 && fans.some((f) => !f.card && !f.header);
  return (
    <section className="fan-now" aria-label="Fans now">
      <ul className="bu-items fan-list" aria-label="Fans">
        {fans.map((f, i) => (
          <li key={`${f.label}-${i}`} className={f.rpm === 0 ? "is-off" : undefined}>
            <b>{f.card ? "Card" : f.header ?? ""}</b>
            <span>
              {f.label}, {f.rpm === 0 ? "stopped" : <>{rpm(f.rpm)}{f.top ? <span className="faint"> of {rpm(f.top)}</span> : null}</>}
              {f.top && f.rpm > 0 ? <i className="fan-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.round((f.rpm / f.top) * 100))}%` }} /></i> : null}
            </span>
          </li>
        ))}
      </ul>
      {unnamed && <p className="bu-note">The board doesn't say which header each fan is on.</p>}
      {fans.some((f) => f.card) && <p className="bu-note">The graphics card runs its own fans from its own heat.</p>}
      {curve && <Curve curve={curve} />}
    </section>
  );
}

/** The fastest fan against the processor's heat over the day: a line through each 5° band, and what it comes to in words. */
function Curve({ curve }: { curve: FanCurve }) {
  const temp = useTemp();
  const { steps, from, to } = curve;
  const W = 260, H = 84, pad = 6;
  const t0 = from.temp, t1 = to.temp;
  const lo = Math.min(...steps.map((s) => s.rpm)), hi = Math.max(...steps.map((s) => s.rpm));
  const span = Math.max(hi - lo, hi * 0.2, 200);
  const x = (t: number) => pad + ((t - t0) / Math.max(1, t1 - t0)) * (W - pad * 2);
  const y = (r: number) => H - pad - ((r - (hi - span)) / span) * (H - pad * 2);
  const line = steps.map((s) => `${x(s.temp).toFixed(1)},${y(s.rpm).toFixed(1)}`).join(" ");
  const says = curve.flat
    ? `Your fastest fan held near ${rpm(Math.round((from.rpm + to.rpm) / 2))} whatever the processor's heat over the last day.`
    : `Your fastest fan ran near ${rpm(from.rpm)} with the processor at ${temp(from.temp)}, and ${rpm(to.rpm)} at ${temp(to.temp)}.`;
  return (
    <figure className="fan-curve">
      <figcaption className="part-side-h">As it warms</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={says}>
        <polyline points={line} fill="none" />
        {steps.map((s) => <circle key={s.temp} cx={x(s.temp)} cy={y(s.rpm)} r={2.5} />)}
      </svg>
      <div className="fan-curve-axis faint" aria-hidden="true"><span>{temp(from.temp)}</span><span>{temp(to.temp)}</span></div>
      <p className="bu-note">{says}</p>
    </figure>
  );
}
