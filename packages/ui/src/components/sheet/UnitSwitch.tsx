// Two graphics chips, two screens: which one the whole page is about, beside the part's kind over its name.
import type { UnitFacts } from "@rig/core";

/** "NVIDIA GeForce RTX 3070" as "RTX 3070": the maker is in the big name under it. */
export const shortUnit = (name: string) => name.replace(/\((R|TM)\)/gi, "").replace(/^(NVIDIA |AMD |Intel |Advanced Micro Devices,? (Inc\.? )?)/i, "").replace(/^(GeForce|Radeon) (?=(RTX|GTX|RX|Pro|\d{3}M))/i, "").replace(/ (Laptop )?(GPU|Graphics)$/i, "").replace(/\s+/g, " ").trim() || name;

export function UnitSwitch({ units, at, onPick, label }: { units: readonly UnitFacts[]; at: string; onPick: (id: string) => void; label: string }) {
  if (units.length < 2) return null;
  if (units.length > 3) return <select className="ps-units-menu" aria-label={label} value={at} onChange={(e) => onPick(e.target.value)}>{units.map((u) => <option key={u.id} value={u.id}>{shortUnit(u.name)}</option>)}</select>;
  return (
    <div className="ps-units" role="group" aria-label={label}>
      {units.map((u) => <button key={u.id} type="button" data-unit={u.id} aria-pressed={u.id === at} onClick={() => onPick(u.id)}>{shortUnit(u.name)}</button>)}
    </div>
  );
}
