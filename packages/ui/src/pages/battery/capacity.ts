import type { Part } from "@rig/core";

/** "66.8 Wh (89%)", the Capacity row ("Capacity now" from an older Rig): what a full charge holds, and that as a share of new. */
export function capacityOf(part: Part) {
  const m = /^([\d.]+) Wh(?: of ([\d.]+) Wh)? \((\d+)%\)$/.exec(part.specs.find(([k]) => /^Capacity( now)?$/.test(k))?.[1] ?? "");
  return m ? { wh: parseFloat(m[1]), ...(m[2] ? { design: parseFloat(m[2]) } : {}), share: Number(m[3]) } : null;
}

/** "68.9 Wh" as a number. */
export const inWh = (t: unknown) => (typeof t === "string" ? parseFloat(t.replace(/,/g, "")) || undefined : undefined);
