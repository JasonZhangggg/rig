// What to check, in a few words after "Check first:", for a part that may fit: shown after "Check first" on its row, so the person learns
// what stands between it and "Fits" without opening it. Read from core's sentence (fitOf in core/src/shop.ts); a
// sentence it doesn't know gives none, and the row still says "Check first" and the full reason when opened.
import type { Fit } from "@rig/core";

const reasons: [RegExp, string][] = [
  [/power supply's wattage/i, "your power supply's wattage"],
  [/^Tight on your/i, "tight on your power supply"],
  [/different kit/i, "a different kit from yours"],
  [/memory slots/i, "how many memory slots"],
  [/most memory it takes/i, "the most memory your board takes"],
  [/2\.5-inch bay/i, "a free 2.5-inch bay"],
  [/replace a drive|Replaces .*drive/i, "replaces a drive"],
  [/free M\.2 slot/i, "a free M.2 slot"],
  [/shares lanes with SATA/i, "SATA ports it turns off"],
  [/couldn't tell which socket/i, "which socket"],
  [/BIOS update/i, "may need a BIOS update"],
  [/radiator|side panel/i, "room in your case"],
  [/fan mounts|\bmounts\b.*fan headers|case for free .*mounts/i, "free fan mounts in your case"],
  [/little to spare/i, "little to spare"],
];

/** The short reason for a "check" verdict, or null when there's none to give. */
export function checkWhat(fit: Fit): string | null {
  if (fit.verdict !== "check") return null;
  return reasons.find(([r]) => r.test(fit.why))?.[1] ?? null;
}
