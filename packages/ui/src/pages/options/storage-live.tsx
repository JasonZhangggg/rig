// Look A: every drive as a lane on one clock. Reads rise from the middle and writes hang under it; its heat runs below, against its limit.
import { factWords, formatTemp, spaceText } from "@rig/core";
import { useTempUnit } from "../../state";
import { LaneClock, LanePlot, topOf } from "./memory-lane";
import { mbs, StorageShell, type Drive, type StorageProps } from "./storage-parts";
import { SlowLink } from "./storage-compare";

const WARM_FROM = 20;

export function StorageLive(props: StorageProps) {
  return (
    <StorageShell {...props} all>{({ list, tools }) => (
      <>
        <div className="osa">{list.map((x) => <DriveLane key={x.id} x={x} />)}<LaneClock /></div>
        <table className="osa-t" aria-label="Health and links">
          <thead><tr><th scope="col">Drive</th><th scope="col">Life left</th><th scope="col">Lasts</th><th scope="col">Written</th><th scope="col">Rated for<small>looked up</small></th><th scope="col">Link</th></tr></thead>
          <tbody>{list.map((x) => (
            <tr key={x.id}><th scope="row">{x.letters || x.name}</th><td>{x.life === undefined ? "–" : `${x.life}%`}</td><td>{x.lasts ?? "–"}</td><td>{x.wrote === undefined ? "–" : factWords(x.wrote, "bytes")}</td><td>{x.rated === undefined ? "–" : factWords(x.rated, "bytes")}</td><td className={x.carries && x.carriesMost && x.carries < x.carriesMost * 0.99 ? "look" : undefined}><SlowLink x={x} /></td></tr>
          ))}</tbody>
        </table>
        {tools}
      </>
    )}</StorageShell>
  );
}

function DriveLane({ x }: { x: Drive }) {
  const unit = useTempUnit();
  // Windows' own drive has the room; the others are thin lanes, whatever they do, so nothing moves.
  const thin = !x.d.system, top = topOf(10e6, x.read.trace, x.write.trace), h = thin ? 26 : 72, limit = x.warnAt ?? x.now?.limit;
  const share = x.free !== undefined && x.total ? 1 - x.free / x.total : undefined;
  return (
    <section className={`osa-d${thin ? " is-thin" : ""}`} aria-label={x.name}>
      <header>
        <h2>{x.letters && `${x.letters} `}{x.name}</h2>
        {x.free !== undefined ? <><i aria-hidden="true"><b style={{ width: `${(share ?? 0) * 100}%` }} /></i><p><b>{spaceText(x.free)}</b> free of {spaceText(x.total)}</p></> : <p>{spaceText(x.d.sizeGb)}, not in use</p>}
      </header>
      <div className="osa-row">
        <div>
          <LanePlot lines={[{ trace: x.read.trace, blue: true }]} top={top * 1.03} h={h} />
          <LanePlot lines={[{ trace: x.write.trace, down: true }]} top={top * 1.03} h={h} marks={[{ at: 0, text: `Scale to ${mbs(top).replace(/\.0$/, "")} MB/s` }]} />
        </div>
        <dl>
          <div style={{ height: h }}><dt className="is-read">Read</dt><dd className={x.read.now ? undefined : "none"}>{x.read.now === undefined ? "–" : mbs(x.read.now)}<small>MB/s</small></dd></div>
          <div style={{ height: h }}><dt>Write</dt><dd className={x.write.now ? undefined : "none"}>{x.write.now === undefined ? "–" : mbs(x.write.now)}<small>MB/s</small></dd></div>
        </dl>
      </div>
      {x.temp.now !== undefined && (
        <div className="osa-row is-heat">
          <LanePlot lines={[{ trace: x.temp.trace }]} from={WARM_FROM} top={(limit ?? 80) + 5} h={36} {...(limit ? { limit: { at: limit, text: `${formatTemp(limit, unit)} ${x.warnAt ? "limit" : "usual limit"}` } } : {})} />
          <dl><div style={{ height: 36 }}><dt>Heat</dt><dd className={x.warm ? "look" : undefined}>{formatTemp(x.temp.now, unit)}</dd></div></dl>
        </div>
      )}
    </section>
  );
}
