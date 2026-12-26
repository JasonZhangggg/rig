// The battery itself, as wide as what it held new: blue is in it now, dark is room, hatched is gone for good, and the
// dashed line is where charging stops.
import type { BatteryView } from "@rig/core";

export const inWh = (t: unknown) => (typeof t === "string" ? parseFloat(t.replace(/,/g, "")) || undefined : undefined);

/** What it's doing, in a few words: "1 h 20 min left, using 41 W". */
export function stateWords(b: BatteryView): string {
  const stops = b.charge?.stopsAt, at = b.watts ? `${b.watts} W` : null;
  if (b.state === "discharging") return b.time?.figure ? `${b.time.figure} left${at ? `, using ${at}` : ""}` : at ? `Using ${at}` : "On battery";
  if (b.state === "charging") return b.time?.figure ? `Full in ${b.time.figure}${at ? `, at ${at}` : ""}` : at ? `Charging at ${at}` : "Charging";
  if (b.state !== "plugged") return "";
  return (b.level ?? 0) >= 99 ? "Plugged in, full" : stops != null && stops < 100 ? `Plugged in, stops at ${stops}%` : "Plugged in, not charging";
}

/** `both`: two batteries share one charge, so only the first says it. */
export function BatteryBody({ battery: b, full, design, holds, both, says }: { battery?: BatteryView; full?: number; design?: number; holds?: string; both?: boolean; says: boolean }) {
  const level = b?.level == null ? null : Math.max(0, Math.min(100, b.level)), whole = Math.max(design ?? 0, full ?? 0), share = whole && full ? full / whole : 1, stops = b?.charge?.stopsAt;
  const low = level !== null && level <= 15 && b?.state !== "charging";
  return (
    <div className={`cell${low ? " is-look" : ""}`}>
      <div className="cell-body">
        <div className="cell-in">
          {level !== null && <i className="cell-fill" style={{ transform: `scaleX(${((level / 100) * share).toFixed(4)})` }} />}
          {share < 0.995 && <i className="cell-gone" style={{ left: `${share * 100}%` }} />}
          {stops != null && stops < 100 && <i className="cell-stop" style={{ left: `${stops * share}%` }} />}
          {says && level !== null && <p><b>{level}<small>%</small></b><span>{stateWords(b!)}{both ? ", both together" : ""}</span></p>}
        </div>
      </div>
      {full !== undefined && (
        <dl className="cell-ends">
          {level !== null && !both && <div><dd>{((full * level) / 100).toFixed(1)} Wh</dd><dt>in it now</dt></div>}
          <div data-fact={holds ? "battery.full battery.holds" : "battery.full"}><dd>{full.toFixed(1)} Wh</dd><dt>{design ? `holds now${holds ? `, ${holds}` : ""}` : "holds full"}</dt></div>
          {design !== undefined && <div data-fact="battery.design"><dd>{design.toFixed(1)} Wh</dd><dt>new</dt></div>}
        </dl>
      )}
    </div>
  );
}
