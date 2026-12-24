// What sleeping cost: a night that used a lot against what one usually does, and the week's other sleeps as short rows.
import { useState } from "react";
import { asleepFor, sleepCause, sleepWhen, type SleepView } from "@rig/core";
import { dateText } from "../../dateText";
import { useApp, useMachineWord } from "../../state";
import { Piece, PlainRows } from "../plainRows";

/** Usual is under this, percent an hour (sleeps.ts says "under 1%"). */
const USUAL = 1;
const time = (t: number) => dateText(t, { hour: "numeric", minute: "2-digit" });

export function Sleeps({ sleeps }: { sleeps: readonly SleepView[] }) {
  const now = Date.now(), bad = sleeps.find((s) => s.heavy), rest = sleeps.filter((s) => s !== bad);
  return (
    <>
      {bad && <Night sleep={bad} when={sleepWhen(bad, now)} />}
      {rest.length > 0 && (
        <Piece title={bad ? "Other sleeps" : "While asleep"}>
          <PlainRows label="Recent sleeps on battery" rows={rest.map((s) => ({ id: `sleep.${s.from}`, label: sleepWhen(s, now), text: `${asleepFor(s.hours)}, used ${s.used}%`, what: `${time(s.from)} to ${time(s.to)}, ${s.fromPct}% to ${s.toPct}%`, look: s.heavy }))} />
        </Piece>
      )}
    </>
  );
}

function Night({ sleep: s, when }: { sleep: SleepView; when: string }) {
  const { ask } = useApp(), cause = sleepCause(s, useMachineWord()), [open, setOpen] = useState(false);
  const usual = Math.max(s.toPct, s.fromPct - s.hours * USUAL), y = (v: number) => 100 - v;
  const woke = s.cause ? `${s.cause.kind === "wifi" ? "Wi-Fi" : s.cause.kind === "network" ? "The network" : s.cause.kind === "timer" ? "Windows" : s.cause.name} woke it ${s.cause.times === 1 ? "once" : `${s.cause.times} times`}` : s.woke ? `Woke ${s.woke === 1 ? "once" : `${s.woke} times`}` : "Something kept it awake";
  return (
    <Piece title={when} end={<b className="night-used">−{s.used}%</b>} className="night">
      <div className="night-chart" role="img" aria-label={`${asleepFor(s.hours)} asleep, ${s.fromPct}% to ${s.toPct}%. Usual is ${Math.round(usual)}%.`}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="heat-grid" d="M0 0H100M0 50H100M0 100H100" />
          <path className="night-more" d={`M0 ${y(s.fromPct)}L100 ${y(usual)}V${y(s.toPct)}Z`} />
          <path className="night-usual" d={`M0 ${y(s.fromPct)}L100 ${y(usual)}`} />
          <path className="night-line" d={`M0 ${y(s.fromPct)}L100 ${y(s.toPct)}`} />
        </svg>
        <span className="night-from" style={{ top: `${y(s.fromPct)}%` }}>{s.fromPct}%</span><span className="night-to" style={{ top: `${y(s.toPct)}%` }}>{s.toPct}%</span>
        {usual - s.toPct > 14 && <span className="night-to is-usual" style={{ top: `${y(usual)}%` }}>Usual</span>}
      </div>
      <p className="lp-ends"><span>{time(s.from)}</span><span>{time(s.to)}</span></p>
      <div className="lp-acts">
        <button type="button" className="btn sm" aria-expanded={open} aria-controls="night-why" onClick={() => setOpen(!open)}>{woke}</button>
        {cause && <button type="button" className="btn ghost sm" onClick={() => ask(cause.ask, { fresh: true })}>Ask about it</button>}
      </div>
      {cause && <div id="night-why" className="night-why" hidden={!open}><p>{cause.what}</p><p>{cause.next}</p></div>}
    </Piece>
  );
}
