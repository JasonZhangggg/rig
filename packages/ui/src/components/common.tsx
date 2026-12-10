import type { DiffRow } from "@rig/core";

export const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

/** A drawn cross for a close or remove button, `size` px square. */
export const Close = ({ size = 16 }: { size?: number }) => (
  <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
);

export const StatusChip = ({ status }: { status: "applied" | "undone" }) =>
  status === "applied" ? <span className="chip ok">Applied</span> : <span className="chip">Undone</span>;

/**
 * A change's settings, what they were and what they become. `done` is for a change in the record: once applied its
 * columns are Before and Now; once undone, what Rig had set and Now, so the struck value is the one no longer in place.
 * Before anything is applied nothing is struck: the Now column is still what the PC has.
 */
export function DiffTable({ rows, done }: { rows: DiffRow[]; done?: "applied" | "undone" }) {
  const [a, b] = done === "applied" ? ["Before", "Now"] : done === "undone" ? ["Rig had set", "Now"] : ["Now", "After"];
  return (
    <table className={done ? "diff" : "diff pending"}>
      <thead><tr><th>Setting</th><th>{a}</th><th className="arrow"><span className="sr-only">changes to</span></th><th>{b}</th></tr></thead>
      <tbody>
        {rows.map(([k, was, then]) => {
          const [from, to] = done === "undone" ? [then, was] : [was, then];
          return <tr key={k}><td>{k}</td><td className="before">{from}</td><td className="arrow">→</td><td className="after">{to}</td></tr>;
        })}
      </tbody>
    </table>
  );
}


/** The mark beside a reading that runs warm, so warm doesn't rest on color alone. */
export const Warm = () => (
  <span className="warm-mark"><svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true"><path d="M5 1.5 9 8.5H1z" fill="currentColor" /></svg><span className="sr-only">, running warm</span></span>
);
