// A place's sensors, live: the name, what it reads now, and its last five minutes as a line. Pointing at one gives its
// lowest, average and highest; pressing it opens it bigger. The Sensors tab has every one of them in full.
import { useMemo, useState } from "react";
import type { SensorRow } from "@rig/core";
import { useTip } from "../Tip";
import { SensorDetail, Spark, useSensorWords } from "./SensorTable";

export function LiveRows({ title, rows }: { title: string; rows: readonly SensorRow[] }) {
  const { say, unit, stats } = useSensorWords();
  const [open, setOpen] = useState<string | null>(null);
  const tip = useTip();
  const live = rows.filter((r) => r.reading?.value != null), picked = live.find((r) => r.id === open);
  if (!live.length) return null;
  const about = (r: SensorRow) => {
    const { lo, av, hi } = stats(r), u = unit(r) ? ` ${unit(r)}` : "";
    return { title: r.label, ...(r.reading!.text === undefined ? { rows: [{ name: "Lowest", value: `${say(r, lo)}${u}` }, ...(av === null ? [] : [{ name: "Average", value: `${say(r, av)}${u}` }]), { name: "Highest", value: `${say(r, hi)}${u}` }] } : {}), ...(r.what ? { note: r.what } : {}) };
  };
  return (
    <section className="ps-card lv-live" aria-label={title} onPointerLeave={tip.hide}>
      <div className="ps-h"><h2>{title}</h2></div>
      <ul>
        {live.map((r) => {
          const { t } = stats(r), words = r.reading!.text;
          return (
            <li key={r.id} data-sensor={r.id}>
              <button type="button" aria-haspopup="dialog" onClick={() => setOpen(r.id)} onPointerEnter={(e) => { if (e.pointerType !== "touch") tip.show(e.currentTarget, about(r)); }} onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) tip.show(e.currentTarget, about(r)); }} onBlur={tip.hide}>
                <span>{r.label}</span>
                <b className={words === undefined ? undefined : "is-words"}>{words ?? <>{say(r, r.reading!.value)}<small>{unit(r)}</small></>}</b>
                {words === undefined && <i>{t && <Spark trace={t} type={r.reading!.type} />}</i>}
              </button>
            </li>
          );
        })}
      </ul>
      {tip.node}
      {picked && <SensorDetail row={picked} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** The sensors whose id in the parts' table starts with one of these, in that order. */
export function useRowsOf(rows: readonly SensorRow[], ids: readonly string[]): SensorRow[] {
  const key = ids.join();
  return useMemo(() => ids.flatMap((id) => rows.filter((r) => r.id === id || r.id.startsWith(`${id}:`))), [rows, key]); // eslint-disable-line react-hooks/exhaustive-deps
}
