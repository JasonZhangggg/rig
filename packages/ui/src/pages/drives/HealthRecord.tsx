// A drive's own counters, as CrystalDiskInfo lists them, each with what it means in a sentence. SATA drives also mark
// themselves: their mark now, their worst, and the limit they fail at. A row is amber or red only past that limit.
// The rows are a grid, which drops a table's roles in some browsers, so they're written out.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { healthRecord, type HealthRecord as Counters, type UnitFacts } from "@rig/core";
import { DetailSheet } from "../../components/DetailSheet";
import { useTempText } from "../../state";

/** Counters of a drive's heat, which moves: NVMe's 02, and SATA's C2 and BE. Performance has it. */
const HEAT = { nvme: [0x02], sata: [0xc2, 0xbe] };

/** The picked drive's record less its heat, or null away from the PC, which keeps the table. */
export function useHealthRecord(unit: UnitFacts): Counters | null {
  return useMemo(() => {
    const r = healthRecord(unit);
    return "rows" in r ? { ...r, rows: r.rows.filter((x) => !HEAT[r.kind].includes(parseInt(x.id, 16))) } : null;
  }, [unit]);
}

/** The whole table in the pop-up, on the counter it was opened from. */
export function HealthSheet({ record, name, at, onClose }: { record: Counters; name: string; at?: string; onClose: () => void }) {
  const [raw, setRaw] = useState(false), ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (at) ref.current?.querySelector(`[data-counter="${at}"]`)?.scrollIntoView?.({ block: "center" }); }, [at]);
  return (
    <DetailSheet title="Health table" line={`${record.rows.length} counters, ${name}`} wide={record.kind === "sata"} onClose={onClose}
      actions={record.rows.some((r) => r.raw) && <button type="button" className="hr-raw" aria-pressed={raw} onClick={() => setRaw(!raw)}>Raw values</button>}>
      <div ref={ref} className="hr-in"><HealthRecord record={record} raw={raw} at={at} facts="ssd.table" /></div>
    </DetailSheet>
  );
}

export function HealthRecord({ record, raw = false, at, facts }: { record: Counters; /** The counter to mark. */ at?: string; /** The facts it shows, by id. */ facts?: string; /** The bytes as the drive sent them, in hex, in place of the value. */ raw?: boolean }) {
  const inUnit = useTempText();
  const sata = record.kind === "sata";
  const num = (n: number | undefined): ReactNode => (n === undefined ? "" : n);
  return (
    <table className={`hr${sata ? " is-sata" : ""}${raw ? " is-raw" : ""}`} role="table" aria-label="Health record" data-fact={facts}>
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader" scope="col">Counter</th>
          <th role="columnheader" scope="col" className="hr-n">{raw ? "Raw value" : "Value"}</th>
          {sata && <><th role="columnheader" scope="col" className="hr-n hr-mark">Current</th><th role="columnheader" scope="col" className="hr-n hr-mark">Worst</th><th role="columnheader" scope="col" className="hr-n hr-mark">Limit</th></>}
          <th role="columnheader" scope="col" className="hr-says">What it means</th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {record.rows.map((r) => (
          <tr role="row" key={r.id} data-counter={r.id} className={[r.tone && `is-${r.tone}`, r.id === at && "is-at"].filter(Boolean).join(" ") || undefined}>
            <th role="rowheader" scope="row"><code>{r.id}</code><span>{r.name}</span></th>
            <td role="cell" className="hr-n hr-v">{raw ? <code>{r.raw ?? ""}</code> : inUnit(r.value)}{r.tone && <span className="sr-only">{r.tone === "bad" ? ", past the drive's own limit" : ", worth a look"}</span>}</td>
            {sata && <><td role="cell" className="hr-n hr-mark">{num(r.now)}</td><td role="cell" className="hr-n hr-mark">{num(r.worst)}</td><td role="cell" className="hr-n hr-mark">{num(r.limit)}</td></>}
            <td role="cell" className="hr-says">{inUnit(r.says)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
