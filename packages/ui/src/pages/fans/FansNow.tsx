import { useMemo } from "react";
import { coolerLine, drawnCooler, fanCurve, fansNow, ignoresDuty, type FanCurve } from "@rig/core";
import { lastOnly } from "../../heatWords";
import { useHistory } from "../../reads";
import { useApp, useTemp } from "../../state";
import { useBoardShape } from "../board/boardStage";

const rpm = (n: number) => `${n.toLocaleString("en-US")} rpm`;

/**
 * Every fan as it spins now, one line each: its speed, and the header it's on where the board names it. Under them, how the fans answered the processor's heat over the last day, as a small
 * curve and one sentence.
 */
export function FansNow() {
  const { pc } = useApp();
  const board = useBoardShape();
  // A typical board's headers are a guess, so no fan is put on one.
  const guessed = board.source === "generic" || board.source === "estimated";
  const headers = useMemo(() => (guessed ? [] : board.items.filter((i) => i.kind === "fan")), [board, guessed]);
  const fans = useMemo(() => fansNow(pc.readings ?? [], headers), [pc.readings, headers]);
  const history = useHistory("24h");
  const curve = useMemo(() => (history ? fanCurve(history) : undefined), [history]);
  if (!fans.length) return null;
  const unnamed = headers.length > 0 && fans.some((f) => !f.card && !f.header);
  // The fan Rig's cooler guess took for the pump (guessCooler), while the 3D view draws that guess: said as the view has it.
  const pumpName = coolerLine(pc) ? pc.cooler?.pump : undefined;
  const pump = pumpName ? fans.find((f) => !f.card && f.name === pumpName) : undefined;
  // The other signs a liquid cooler was guessed from (a USB controller, its software): the drawing is a guess, so it's said as one.
  const guess = !pump && drawnCooler(pc).source === "estimated" ? coolerLine(pc) : null;
  // A fan with no speed now that has turned before (fansNow leaves out inputs that never have). Not the processor's, which shouldn't stop for long.
  const stopped = fans.filter((f) => !f.card && f.rpm === 0 && f.label !== "CPU fan");
  // A fan running fast while set low isn't following the board: a pump, or a header that gives it full power.
  const fixed = fans.filter((f) => f !== pump && !f.card && ignoresDuty(f, pc.kind === "laptop" ? "laptop" : "tower"));
  return (
    <section className="fan-now" aria-label={lastOnly(pc) ? "Fans at the last reading" : "Fans now"}>
      <ul className="bu-items fan-list" aria-label="Fans">
        {fans.map((f, i) => (
          <li key={`${f.label}-${i}`} className={f.rpm === 0 ? "is-off" : undefined}>
            <b>{f.label}</b>
            <span>{f.rpm === 0 ? "Stopped" : rpm(f.rpm)}{f.duty != null && (f.duty > 0 || f.rpm > 0) ? <span className="faint">, set to {f.duty}%</span> : null}{f.header ? <span className="faint">, on {f.header}</span> : null}</span>
          </li>
        ))}
      </ul>
      {(unnamed || pump || guess || stopped.length > 0 || fixed.length > 0 || fans.some((f) => f.card)) && (
        <p className="bu-note">
          {unnamed && "The board doesn't say which header each fan is on. "}
          {stopped.length > 0 && `${stopped.length === 1 ? `${stopped[0].label} is stopped right now.` : "Some fans are stopped right now."} Many fans stop while the PC is cool and start again as it warms. `}
          {pump && `Rig's guess: ${pump.label} looks like a liquid cooler's pump, so the 3D view draws a liquid cooler. If it's wrong, pick Air under Customize on My PC. `}
          {guess && `Rig's guess: ${guess[0].toLowerCase()}${guess.slice(1)} `}
          {fixed.length > 0 && `${fixed.map((f) => f.label).join(" and ")} ${fixed.length === 1 ? "runs" : "run"} fast while set low, so ${fixed.length === 1 ? "it may be a pump or a fan" : "they may be pumps or fans"} on a header that runs at one speed. `}
          {fans.some((f) => f.card) && "The graphics card runs its own fans from its own heat."}
        </p>
      )}
      {curve && <Curve curve={curve} />}
    </section>
  );
}

/** The board's fastest fan against the processor's heat over the day: a line through each 5° band, and what it comes to in words. */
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
  const top = curve.peak;
  const says = curve.flat
    ? `The fastest fan on the board held near ${rpm(Math.round((from.rpm + to.rpm) / 2))} whatever the processor's heat over the last day.`
    : `The fastest fan on the board ran near ${rpm(from.rpm)} with the processor at ${temp(from.temp)}${top ? `, up to ${rpm(top.rpm)} at ${temp(top.temp)}` : ""}, and ${rpm(to.rpm)} at ${temp(to.temp)}.`;
  return (
    <figure className="fan-curve">
      <figcaption className="part-side-h">As it warms</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={says}>
        <polyline points={line} fill="none" />
        {steps.map((s) => <circle key={s.temp} cx={x(s.temp)} cy={y(s.rpm)} r={2} />)}
      </svg>
      <div className="fan-curve-axis faint" aria-hidden="true"><span>{temp(from.temp)}</span><span>{temp(to.temp)}</span></div>
      <p className="bu-note">{says}</p>
    </figure>
  );
}
