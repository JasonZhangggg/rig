// Look A: what memory does right now. In use and committed on one clock, each against its limit; what holds it; then the sticks.
import { appTitle, memText, RUNNING_EVERY_MS, type RunningRead } from "@rig/core";
import { Doors, PartSheet, UnitScope, type SheetProps } from "../../components/sheet";
import { readValue, useRead } from "../../reads";
import { useActions } from "../../state";
import { useHere } from "../logs/Recorder";
import { LaneClock, LanePlot, topOf } from "./memory-lane";
import { channelRate, gb, pairsOf, useMemoryFacts, type Live } from "./memory-facts";

export function MemoryLive(props: SheetProps) {
  const m = useMemoryFacts(props);
  return (
    <PartSheet {...props}>
      <div className="om oma">
        <section className="oma-speed" aria-label="Speed">
          <p className="om-big">{m.now ?? "–"}<small>MT/s now</small></p>
          <p><b>{m.overclocked ? "Overclocked" : m.rated ? "At its rating" : ""}</b>{m.ratedSay}</p>
        </section>
        <section className="oma-lanes" aria-label="The last five minutes">
          <Lane name="In use" live={m.used} limit={m.total} say={`${gb(m.total, 0)} GB installed`} of="full" h={176} blue />
          <Lane name="Committed" live={m.committed} limit={m.promise} say={`${gb(m.promise, 0)} GB limit`} of="of its limit" h={104} />
          <LaneClock />
        </section>
        <div className="oma-two">
          <Holding />
          <section aria-label="Sticks">
            <h2>Sticks</h2>
            <table className="om-t"><tbody>
              {pairsOf(m.slots).map((p) => <tr key={p.name}><th scope="row">{p.name}</th><td>{p.of.partNumber}</td></tr>)}
              <tr><th scope="row">Clock now</th><td>{m.clock} MHz</td></tr>
              {m.now && <tr><th scope="row">A channel moves</th><td>{gb(channelRate(m.now))} GB/s</td></tr>}
              <tr><th scope="row">Type</th><td>{m.type}, {m.text("ram.sticks")}</td></tr>
              <tr><th scope="row">Free slots</th><td>{m.slots.filter((s) => s.free).length || "None"}</td></tr>
              {m.page.now !== undefined && <tr><th scope="row">Page file</th><td>{gb(m.page.now)} of {gb(m.pageSize.now, 0)} GB</td></tr>}
            </tbody></table>
          </section>
        </div>
      </div>
      <UnitScope unit={m.all}><Doors /></UnitScope>
    </PartSheet>
  );
}

function Lane({ name, live, limit, say, of, h, blue }: { name: string; live: Live; limit?: number; say: string; of: string; h: number; blue?: boolean }) {
  if (live.now === undefined) return null;
  const top = limit ? limit * 1.08 : topOf(1, live.trace);
  return (
    <div className="oma-lane">
      <LanePlot lines={[{ trace: live.trace, blue }]} top={top} h={h} {...(limit ? { limit: { at: limit, text: say } } : {})} />
      <dl>
        <dt>{name}</dt>
        <dd className="om-big">{gb(live.now)}<small>GB</small></dd>
        <dd>{limit ? `${Math.round((live.now / limit) * 100)}% ${of}` : null}</dd>
        <dd>{live.high !== undefined && `Highest ${gb(live.high)}`}</dd>
      </dl>
    </div>
  );
}

/** The apps that hold the most, as Logs' Right now lists them. */
function Holding() {
  const { client } = useActions(), here = useHere();
  const read = readValue(useRead<RunningRead>("runningApps", here && !!client.runningApps && ((id) => client.runningApps!(id)), { onChange: false, everyMs: RUNNING_EVERY_MS }));
  if (!read) return null;
  const top = [...read.apps].sort((a, b) => b.memMb - a.memMb).slice(0, 7), most = top[0]?.memMb || 1;
  return (
    <section aria-label="Using the most">
      <h2>Using the most</h2>
      <ul className="oma-apps">{top.map((a) => <li key={a.key}><span>{a.name || appTitle(a.exe)}</span><i><b style={{ width: `${(a.memMb / most) * 100}%` }} /></i><em>{memText(a.memMb)}</em></li>)}</ul>
    </section>
  );
}
