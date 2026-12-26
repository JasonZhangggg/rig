// What the parts' pages share: the row of figures over the chart, the lists under it, a sensor's last five minutes, and when something held the part back in them.
import { useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { ReadingId, FigureId, SensorRow, SensorTrace } from "@rig/core";
import { copy, menuOn } from "../../components/Menu";
import { SensorDetail, strain, useTraces } from "../../components/sheet";
import { useOverDay } from "../../components/sheet/SensorTable";
import { ChartCtx, draws } from "./pick";
import { spansOf, type Span } from "./chartScale";

/** What it was sold as, struck through, before what it's set to. Heard as "stock 2400, now 2933". */
export const Stock = ({ was }: { was: string }) => <><s><span className="sr-only">stock </span>{was}</s><span className="sr-only">, now </span>{" "}</>;

export interface Fig { name: string; /** The stock value it's set past, struck through before it. */ was?: string; value: ReactNode; unit?: string; under?: ReactNode; look?: boolean; fact?: string; /** The sensor behind it: a press draws it in the chart. */ row?: SensorRow }
/** Figures on one baseline: a name over each, and what it's measured against under it. They stand in the same places whatever they read. */
export function Figs({ label, of }: { label: string; of: readonly (Fig | null | false | undefined)[] }) {
  const shown = of.filter((f): f is Fig => !!f), on = useContext(ChartCtx), kept = useTraces(), day = useOverDay(on?.place), [open, setOpen] = useState<SensorRow | null>(null);
  const said = shown.flatMap((f) => f.row?.reading?.id ?? []).join(), tell = on?.said;
  useEffect(() => { tell?.(said ? said.split(",") : []); }, [said, tell]);
  if (!shown.length) return null;
  return (
    <section className="sp-figs" aria-label={label}>
      <dl>{shown.map((f) => {
        const row = on && draws(f.row) && kept?.get(f.row.reading!.id) ? f.row : undefined, menu = f.row && on ? menuOn(f.name, () => [
          row && { label: "Draw it in the chart", run: () => on.pick(row.id) }, day && { label: "See it over the day", run: day }, { label: "What it means", run: () => setOpen(f.row!) },
          "line", (typeof f.value === "string" || typeof f.value === "number") && { label: "Copy", run: () => copy(`${f.name}: ${f.value}${f.unit ? ` ${f.unit}` : ""}`) }]) : {};
        return (
        <div key={f.name} data-fact={f.fact} data-on={(row && on!.drawn === row.id) || undefined} {...menu}>
          <dt>{row ? <button type="button" title="Draw it in the chart" onClick={() => on!.pick(row.id)}>{f.name}</button> : f.name}</dt>
          <dd className={f.look ? "is-look" : undefined}>{f.was && <Stock was={f.was} />}<b data-two={/^\d$/.test(String(f.value)) && f.unit ? "" : undefined}>{f.value}</b>{f.unit && <small>{f.unit}</small>}</dd>
          <dd className="sp-under">{f.under}</dd>
        </div>
        );
      })}</dl>
      {open && <SensorDetail row={open} place={on?.place} onClose={() => setOpen(null)} />}
    </section>
  );
}

export type Fact = [name: string, value: ReactNode, id?: ReadingId | FigureId, look?: boolean];
/** Two lists side by side, for Simple: Full lists every sensor under them. A fact with no value isn't there, and neither is a list with none. */
export function Lists({ label, of }: { label: string; of: readonly (readonly (Fact | null | false | undefined)[])[] }) {
  const on = useContext(ChartCtx);
  const lists = on?.full ? [] : of.map((l) => l.filter((f): f is Fact => !!f && f[1] !== undefined && f[1] !== null)).filter((l) => l.length);
  if (!lists.length) return null;
  return (
    <section className="sp-lists" aria-label={label}>
      {lists.map((l, i) => <dl key={i}>{l.map(([k, v, id, look]) => <div key={k} data-fact={id}><dt>{k}</dt><dd className={look ? "is-look" : undefined}>{v}</dd></div>)}</dl>)}
    </section>
  );
}

/** A sensor's last five minutes, in the unit it's said in, or null where only the newest reading is known (the website). */
export function useSeries(row: SensorRow | undefined, as: (v: number) => number = (v) => v): SensorTrace["points"] | null {
  const kept = useTraces(), trace = row?.reading && kept?.get(row.reading.id);
  return trace ? trace.points.map((p) => ({ t: p.t, v: p.v === null ? null : as(p.v) })) : null;
}

/** When something held a part back in the last five minutes, by the sensor that says so in words, while it had work to do. `limit`: the power limit it's at, "65 W ". */
export function useHeld(why: SensorRow | undefined, loads: SensorTrace["points"] | null, works: number, limit = ""): { spans: Span[]; words: string } | undefined {
  const kept = useTraces(), id = why?.reading?.id, said = id === undefined ? undefined : kept?.get(id)?.points;
  return useMemo(() => {
    if (!said || !kept || id === undefined) return undefined;
    // By the moment: one sensor's line may start before the other's (sensorTrace.ts).
    const load = new Map(loads?.map((p) => [p.t, p.v])), words = said.map((p) => kept.words(id, p.v)), on = (i: number) => (load.get(said[i].t) ?? 100) >= works && strain(words[i]) > 0, all = words.filter((_, i) => on(i));
    return { spans: spansOf(said, on), words: all.every((w) => strain(w) === 2) ? "Held back by heat" : all.every((w) => /power limit|current limit/i.test(w!)) ? `Held at the ${limit}power limit` : "Held back" };
  }, [said, id, kept, loads, works, limit]);
}
