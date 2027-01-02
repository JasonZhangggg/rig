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
  const usual = Math.max(s.toPct, s.fromPct - s.hours * USUAL);
  const woke = s.cause ? `${s.cause.kind === "wifi" ? "Wi-Fi" : s.cause.kind === "network" ? "The network" : s.cause.kind === "timer" ? "Windows" : s.cause.name} woke it ${s.cause.times === 1 ? "once" : `${s.cause.times} times`}` : s.woke ? `Woke ${s.woke === 1 ? "once" : `${s.woke} times`}` : "Something kept it awake";
  return (
    <Piece title={when} end={<b className="night-used">−{s.used}%</b>}>
      <PlainRows label={when} rows={[
        { id: "night.went", label: `Asleep ${asleepFor(s.hours)}`, text: `${s.fromPct}% to ${s.toPct}%`, look: true },
        usual > s.toPct && { id: "night.usual", label: "A usual sleep leaves", text: `${Math.round(usual)}%`, what: `Under ${USUAL}% an hour.` },
        { id: "night.when", label: "When", text: `${time(s.from)} to ${time(s.to)}` },
      ]} />
      <div className="lp-acts">
        <button type="button" className="btn sm" aria-expanded={open} aria-controls="night-why" onClick={() => setOpen(!open)}>{woke}</button>
        {cause && <button type="button" className="btn ghost sm" onClick={() => ask(cause.ask, { fresh: true })}>Ask about it</button>}
      </div>
      {cause && <div id="night-why" className="night-why" hidden={!open}><p>{cause.what}</p><p>{cause.next}</p></div>}
    </Piece>
  );
}
