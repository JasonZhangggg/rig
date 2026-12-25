// What the four Simple pages share: the row of figures over the chart, the lists under it, and a sensor's last five minutes.
import type { ReactNode } from "react";
import type { ReadingId, FigureId, SensorRow, SensorTrace } from "@rig/core";
import { useTraces } from "../../components/sheet";

/** What it was sold as, struck through, before what it's set to. Heard as "stock 2400, now 2933". */
export const Stock = ({ was }: { was: string }) => <><s><span className="sr-only">stock </span>{was}</s><span className="sr-only">, now </span>{" "}</>;

export interface Fig { name: string; /** The stock value it's set past, struck through before it. */ was?: string; value: ReactNode; unit?: string; under?: ReactNode; look?: boolean; fact?: string }
/** Figures on one baseline: a name over each, and what it's measured against under it. They stand in the same places whatever they read. */
export function Figs({ label, of }: { label: string; of: readonly (Fig | null | false | undefined)[] }) {
  const shown = of.filter((f): f is Fig => !!f);
  if (!shown.length) return null;
  return (
    <section className="sp-figs" aria-label={label}>
      <dl>{shown.map((f) => (
        <div key={f.name} data-fact={f.fact}>
          <dt>{f.name}</dt>
          <dd className={f.look ? "is-look" : undefined}>{f.was && <Stock was={f.was} />}<b>{f.value}</b>{f.unit && <small>{f.unit}</small>}</dd>
          <dd className="sp-under">{f.under}</dd>
        </div>
      ))}</dl>
    </section>
  );
}

export type Fact = [name: string, value: ReactNode, id?: ReadingId | FigureId, look?: boolean];
/** Two lists side by side. A fact with no value isn't there, and neither is a list with none. */
export function Lists({ label, of }: { label: string; of: readonly (readonly (Fact | null | false | undefined)[])[] }) {
  const lists = of.map((l) => l.filter((f): f is Fact => !!f && f[1] !== undefined && f[1] !== null)).filter((l) => l.length);
  if (!lists.length) return null;
  return (
    <section className="sp-lists" aria-label={label}>
      {lists.map((l, i) => <dl key={i}>{l.map(([k, v, id, look]) => <div key={k} data-fact={id}><dt>{k}</dt><dd className={look ? "is-look" : undefined}>{v}</dd></div>)}</dl>)}
    </section>
  );
}

/** A few facts in one line, under the same columns as the figures. */
export function Strip({ label, of }: { label: string; of: readonly Fact[] }) {
  const shown = of.filter(([, v]) => v !== undefined && v !== null);
  return shown.length ? <section className="sp-strip" aria-label={label}><dl>{shown.map(([k, v, id]) => <div key={k} data-fact={id}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section> : null;
}

/** A sensor's last five minutes, in the unit it's said in, or null where only the newest reading is known (the website). */
export function useSeries(row: SensorRow | undefined, as: (v: number) => number = (v) => v): SensorTrace["points"] | null {
  const kept = useTraces(), trace = row?.reading && kept?.get(row.reading.id);
  return trace ? trace.points.map((p) => ({ t: p.t, v: p.v === null ? null : as(p.v) })) : null;
}
