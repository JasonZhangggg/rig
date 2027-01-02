import type { DriveMap, DriveNow } from "@rig/core";
import { isTight } from "@rig/core";
import type { State } from "./lines";

const isSick = (d: DriveMap) => d.health.sev === "bad" || d.health.sev === "warn";

/** How a drive is doing, in the one place it's said: the worst thing first, and how many when there's more than one. */
export function stateOf(d: DriveMap, now: DriveNow | undefined, warm: boolean, care: string | null): State {
  if (isSick(d)) return { text: d.health.text, tone: d.health.sev === "bad" ? "bad" : "look" };
  const look = [...(warm ? ["Running warm"] : []), ...(care ? [care] : []), ...(now?.link?.slow ? ["Slower than it could be"] : [])];
  if (look.length) return { text: look.length > 1 ? `${look.length} things to look at` : look[0], tone: "look" };
  return { text: d.health.text === "Healthy" ? "" : d.health.text };
}

/** The drive the page opens on: one that's failing, then a full one, else the one Windows starts from. */
export function firstDrive(drives: readonly DriveMap[]): number {
  const at = [drives.findIndex((d) => !d.blank && isSick(d)), drives.findIndex(isTight), drives.findIndex((d) => d.system), drives.findIndex((d) => !d.blank)].find((i) => i >= 0);
  return at ?? 0;
}
