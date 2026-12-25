// A part's readings now, as figures with their names: the first one large. They stand in the same places whatever they read.
import type { ReactNode } from "react";

export interface Figure { name: string; value: ReactNode; unit?: string; /** Under it, in a few words: "of 220 W". */ of?: ReactNode; look?: boolean; /** The facts it says, by id. */ fact?: string }

export function Figures({ label, figures, children }: { label: string; figures: readonly (Figure | null | false | undefined)[]; /** A bar or line under them. */ children?: ReactNode }) {
  const shown = figures.filter((f): f is Figure => !!f);
  if (!shown.length) return null;
  return (
    <section className="lv-figs" aria-label={label}>
      <dl>{shown.map((f) => <div key={f.name} data-fact={f.fact}><dt>{f.name}</dt><dd className={f.look ? "is-look" : undefined}><b>{f.value}{f.unit && <small>{f.unit}</small>}</b>{f.of && <span>{f.of}</span>}</dd></div>)}</dl>
      {children}
    </section>
  );
}

/** "2.4 Gb/s" as a figure: its unit small, still read as one value. */
export const Amount = ({ text }: { text: string }) => { const m = /^([<−\d.,]+)\s*([^\s\d.,].*)$/.exec(text); return m ? <>{m[1]}<small> {m[2]}</small></> : <>{text}</>; };
