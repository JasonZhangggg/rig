// A drive's own counters, as CrystalDiskInfo lists them, each with what it means in a sentence. SATA drives also mark
// themselves: their mark now, their worst, and the limit they fail at. A row is amber or red only past that limit.
// The rows are a grid, which drops a table's roles in some browsers, so they're written out.
import { useId, useState, type ReactNode } from "react";
import type { HealthRecord as Record_ } from "@rig/core";
import { useTempText } from "../../state";

export function HealthRecord({ record, title = "Health record" }: { record: Record_; title?: string }) {
  const inUnit = useTempText();
  const [raw, setRaw] = useState(false);
  const id = useId();
  const sata = record.kind === "sata", canRaw = record.rows.some((r) => r.raw);
  const num = (n: number | undefined): ReactNode => (n === undefined ? "" : n);
  return (
    <>
      <div className="ps-h">
        <h2 id={id}>{title}</h2>
        {canRaw && <button type="button" className="hr-raw" aria-pressed={raw} onClick={() => setRaw(!raw)}>Raw values</button>}
      </div>
      <table className={`hr${sata ? " is-sata" : ""}${raw ? " is-raw" : ""}`} role="table" aria-labelledby={id}>
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" scope="col">Counter</th>
            <th role="columnheader" scope="col" className="hr-n">{raw ? "Raw value" : "Value"}</th>
            {sata && <><th role="columnheader" scope="col" className="hr-n hr-mark">Now</th><th role="columnheader" scope="col" className="hr-n hr-mark">Worst</th><th role="columnheader" scope="col" className="hr-n hr-mark">Limit</th></>}
            <th role="columnheader" scope="col" className="hr-says">What it means</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {record.rows.map((r) => (
            <tr role="row" key={r.id} className={r.tone ? `is-${r.tone}` : undefined}>
              <th role="rowheader" scope="row"><code>{r.id}</code><span>{r.name}</span></th>
              <td role="cell" className="hr-n hr-v">{raw ? <code>{r.raw ?? ""}</code> : inUnit(r.value)}{r.tone && <span className="sr-only">{r.tone === "bad" ? ", past the drive's own limit" : ", worth a look"}</span>}</td>
              {sata && <><td role="cell" className="hr-n hr-mark">{num(r.now)}</td><td role="cell" className="hr-n hr-mark">{num(r.worst)}</td><td role="cell" className="hr-n hr-mark">{num(r.limit)}</td></>}
              <td role="cell" className="hr-says">{inUnit(r.says)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
