// A drive's own counters, as CrystalDiskInfo lists them, each with what it means in a sentence. SATA drives also mark
// themselves: their mark now, their worst, and the limit they fail at. A row is amber or red only past that limit.
// The rows are a grid, which drops a table's roles in some browsers, so they're written out.
import { useState, type ReactNode } from "react";
import { healthRecord, unitReadings, type HealthRecord as Counters, type Reading, type UnitFacts } from "@rig/core";
import { SheetCard, useSheet } from "../../components/sheet";
import { useTempText } from "../../state";

/** The record is read twice a day. Its temperature is the one the list and the Sensors tab have now, while there is one. */
function withHeatNow(record: Counters, readings: readonly Reading[], unit: UnitFacts): Counters {
  const now = unitReadings({ readings: [...readings] }, unit).find((r) => r.type === "temperature" && /^(composite )?temperature$/i.test(r.name))?.value;
  return now == null ? record : { ...record, rows: record.rows.map((r) => (r.name === "Temperature" && /°C/.test(r.value) ? { ...r, value: `${Math.round(now)}°C` } : r)) };
}

/** The picked drive's record as a card of its page, with the raw bytes a press away. */
export function HealthCard({ shown }: { /** The facts the figures over it say already. */ shown: readonly string[] }) {
  const { unit, sheet, readings } = useSheet();
  const [raw, setRaw] = useState(false);
  const record = healthRecord(unit), rows = "rows" in record ? withHeatNow(record, readings, unit) : null;
  // The counters Rig also lists by themselves are all in the record. Away from the PC, which keeps the record, they're rows here.
  const groups = sheet.groups.filter((g) => ["nvmeErrors", "sataErrors", "heat"].includes(g.id));
  const of = ["ssd.table", "ssd.read", ...groups.flatMap((g) => g.rows.map((r) => r.id))].filter((id) => !shown.includes(id));
  return (
    <SheetCard title="Health record" of={of} drawn={rows ? of : []}
      chip={rows?.rows.some((r) => r.raw) && <button type="button" className="hr-raw" aria-pressed={raw} onClick={() => setRaw(!raw)}>Raw values</button>}>
      {rows && <HealthRecord record={rows} raw={raw} facts={of.join(" ")} />}
    </SheetCard>
  );
}

export function HealthRecord({ record, raw = false, facts }: { record: Counters; /** The facts it shows, by id. */ facts?: string; /** The bytes as the drive sent them, in hex, in place of the value. */ raw?: boolean }) {
  const inUnit = useTempText();
  const sata = record.kind === "sata";
  const num = (n: number | undefined): ReactNode => (n === undefined ? "" : n);
  return (
    <table className={`hr${sata ? " is-sata" : ""}${raw ? " is-raw" : ""}`} role="table" aria-label="Health record" data-fact={facts}>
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
  );
}
