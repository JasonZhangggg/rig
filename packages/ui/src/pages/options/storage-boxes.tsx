// Look B: CrystalDiskInfo. Every drive's vitals along the top; the picked one's facts and all of its health counters in one view.
import type { ReactNode } from "react";
import { factRow, factWords, formatTemp, linkText, spaceText, type UnitFacts } from "@rig/core";
import { useTempText, useTempUnit } from "../../state";
import { useHealthRecord } from "../drives/HealthRecord";
import { mbs, pcie, StorageShell, type Drive, type StorageProps } from "./storage-parts";

export function StorageBoxes(props: StorageProps) {
  const unit = useTempUnit();
  return (
    <StorageShell {...props}>{({ list, at, pick, tools }) => (
      <>
        <div className="osb-tabs" role="group" aria-label="Drives">
          {list.map((x) => (
            <button key={x.id} type="button" aria-pressed={x === at} onClick={() => pick(x.id)}>
              <b>{x.letters && `${x.letters} `}{x.name}</b>
              <span className={`big${x.state.tone && (x.life ?? 100) < 20 ? " look" : ""}`}>{x.life === undefined ? "–" : `${x.life}%`}<small>life left</small></span>
              <span className={`big${x.warm ? " look" : ""}`}>{x.temp.now === undefined ? "–" : formatTemp(x.temp.now, unit)}<small>{x.warnAt ? `limit ${formatTemp(x.warnAt, unit)}` : "now"}</small></span>
              <i aria-hidden="true"><i style={{ width: `${x.free === undefined ? 0 : (1 - x.free / x.total) * 100}%` }} /></i>
              <span>{x.free === undefined ? `${spaceText(x.d.sizeGb)}, not in use` : <>{spaceText(x.free)} <small>free of {spaceText(x.total)}</small></>}</span>
            </button>
          ))}
        </div>
        <Picked key={at.id} x={at} />
        {tools}
      </>
    )}</StorageShell>
  );
}

type Line = [string, ReactNode, boolean?];
const Box = ({ title, children }: { title: string; children: ReactNode }) => <section className="ob-box" aria-label={title}><h2>{title}</h2>{children}</section>;
const Lines = ({ title, of }: { title: string; of: Line[] }) => { const has = of.filter(([, v]) => v); return has.length ? <Box title={title}><dl className="osb-rows">{has.map(([k, v, look]) => <div key={k}><dt>{k}</dt><dd className={look ? "look" : undefined}>{v}</dd></div>)}</dl></Box> : null; };

function Picked({ x }: { x: Drive }) {
  const fact = (id: string) => factRow(x.unit, id)?.text, plain = (v: number) => mbs(v).replace(/\.0$/, "");
  return (
    <div className="osb">
      <div className="osb-side">
        <Lines title="Now" of={[["Read", x.read.now !== undefined && `${mbs(x.read.now)} MB/s`], ["Write", x.write.now !== undefined && `${mbs(x.write.now)} MB/s`], ["Link", x.linkSay, !!x.linkMost && !!x.link && linkText(x.linkMost) !== linkText(x.link)]]} />
        <Lines title="Looked up" of={[["Rated read", x.ratedRead !== undefined && `${plain(x.ratedRead)} MB/s`], ["Rated write", x.ratedWrite !== undefined && `${plain(x.ratedWrite)} MB/s`], ["Rated for", x.rated !== undefined && factWords(x.rated, "bytes")], ["Flash", fact("ssd.nandType")?.replace(/,.*/, "")]]} />
        <Lines title="Drive" of={[["Link at most", x.linkMost ? pcie(x.linkMost) : fact("ssd.linkMax")], ["Slot at most", x.slotCan && pcie(x.slotCan)], ["Lasts", x.lasts], ["Firmware", fact("ssd.firmware")], ["Standard", fact("ssd.standard")], ["TRIM", fact("ssd.trimOn") === "Yes" ? "On" : fact("ssd.trimOn")], ["Write cache", fact("ssd.writeCache")]]} />
      </div>
      {x.unit && <Counters unit={x.unit} />}
    </div>
  );
}

/** Every counter of the drive's own health table, with the bytes it sent. */
function Counters({ unit }: { unit: UnitFacts }) {
  const record = useHealthRecord(unit), inUnit = useTempText();
  if (!record) return null;
  const sata = record.kind === "sata";
  return (
    <Box title="Health counters">
      <table className={`ob-t osb-c${sata ? " is-sata" : ""}`}>
        <thead><tr><th scope="col">ID</th><th scope="col">Counter</th>{sata && <><th scope="col">Now</th><th scope="col">Worst</th><th scope="col">Limit</th></>}<th scope="col">Value</th>{!sata && <th scope="col">Raw</th>}</tr></thead>
        <tbody>{record.rows.map((r) => <tr key={r.id} className={r.tone ? "look" : undefined}><th scope="row">{r.id}</th><td>{r.name}</td>{sata && <><td>{r.now}</td><td>{r.worst}</td><td>{r.limit}</td></>}<td>{inUnit(r.value)}</td>{!sata && <td className="none">{r.raw?.replace(/^0+(?=.)/, "")}</td>}</tr>)}</tbody>
      </table>
    </Box>
  );
}
