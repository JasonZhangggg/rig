import { describeChange } from "../changes";
import { isBlueScreen } from "../oneEach";
import { isServiceChange, type PCEvent } from "../recordings";

/** Windows starting or shutting down, apart from sleep and the charger, which happen all day. */
export const powerOf = (e: PCEvent): "up" | "down" | null =>
  /^microsoft-windows-kernel-general$/i.test(e.source) ? (e.id === 12 ? "up" : e.id === 13 ? "down" : null) : /^user32$/i.test(e.source) && e.id === 1074 ? "down" : null;
/** An install or update Windows names. One it only half describes ("Something was installed") tells a person nothing. */
export const installed = (e: PCEvent) => e.kind === "change" && !isServiceChange(e) && (!!describeChange(e) || (/windowsupdateclient/i.test(e.source) && e.id === 20) || (/^msiinstaller$/i.test(e.source) && e.id === 1034));

/** How much an event matters to the person, most first: 5 for what stopped the PC, 0 for noise. */
export function weightOf(e: PCEvent): number {
  if (isBlueScreen(e) || e.kind === "shutdown" || (e.kind === "hardware" && e.level !== "warning")) return 5;
  if (e.kind === "driver" || e.kind === "disk" || e.kind === "hardware") return 4;
  if (installed(e)) return 3;
  if (e.kind === "crash") return 2;
  return powerOf(e) ? 1 : 0;
}
