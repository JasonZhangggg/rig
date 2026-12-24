// What a part has no value for, all of it in one small button at the end of its page: a press lists each with its reason.
import { useMemo } from "react";
import { DetailSheet, useDetail } from "../DetailSheet";
import type { UnitSheet } from "./context";

interface Missing { say: string; names: string[]; ids: string[] }

/** Every fact without a value, grouped by its reason. A fact some of the units have says which ones lack it. */
export function missingIn(units: readonly UnitSheet[], said: readonly string[] = []): Missing[] {
  const by = new Map<string, Missing>();
  const lacks = (s: UnitSheet, id: string) => s.rows.get(id)?.value === undefined;
  units.forEach((s, i) => {
    for (const r of s.rows.values()) {
      if (r.value !== undefined || said.includes(r.id)) continue;
      const alike = units.filter((u) => u.rows.has(r.id)), every = alike.every((u) => lacks(u, r.id));
      if (every && units.findIndex((u) => u.rows.has(r.id)) !== i) continue;
      const say = r.say ?? "", m = by.get(say) ?? { say, names: [], ids: [] };
      m.names.push(every ? r.label : `${r.label}, ${s.sheet.name}`);
      if (!m.ids.includes(r.id)) m.ids.push(r.id);
      by.set(say, m);
    }
  });
  return [...by.values()];
}

export function NotReported({ id, units, said, name }: { id: string; units: readonly UnitSheet[]; /** The ones the page says "no" for itself. */ said?: readonly string[]; name: string }) {
  const [open, setOpen] = useDetail(`missing-${id}`);
  const all = useMemo(() => missingIn(units, said), [units, said]);
  const n = all.reduce((k, m) => k + m.names.length, 0);
  if (!n) return null;
  return (
    <div className="lv-missing">
      <button type="button" className="btn ghost sm ps-hang" aria-haspopup="dialog" onClick={() => setOpen("all")}>Not reported ({n})</button>
      {open && (
        <DetailSheet title="Not reported" line={name} onClose={() => setOpen(null)}>
          <dl className="lv-why">{all.map((m) => <div key={m.say} data-fact={m.ids.join(" ")}><dt>{m.say}</dt><dd>{m.names.join(", ")}</dd></div>)}</dl>
        </DetailSheet>
      )}
    </div>
  );
}

