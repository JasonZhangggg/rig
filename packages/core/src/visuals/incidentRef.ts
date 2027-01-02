import { incidentKinds, incidents, type IncidentKind } from "../incidents";
import { machineWord } from "../machineWord";
import type { PCEvent } from "../recordings";
import { none, type Built, type VisualData } from "./data";

/** The crash, reset or shutdown a ref means. The same list and order as the PC block's incidents, so a ref means the same one. */
export function incidentOf(ref: string, d: VisualData): { kind: IncidentKind; event: PCEvent } | Built {
  const list = incidents(d.events), found = /^i[1-9]\d{0,3}$/.test(ref) ? list[Number(ref.slice(1)) - 1] : undefined;
  if (!list.length) return none(`Rig has no crashes, graphics resets or sudden shutdowns on record for this ${machineWord(d.view.kind)}.`);
  if (!found) return none("Rig has no record of that problem.", `incident goes from i1, the newest, to i${list.length}.`);
  const is = incidentKinds.find((k) => k.kind === found.kind)!.is;
  return { kind: found.kind, event: found.events.find(is)! };
}
