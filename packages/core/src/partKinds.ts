// The shapes of the person's own words about their parts (see partEdits.ts), kept apart from it so the manual lookup
// can use them without loading Rig's catalog of parts.

import type { ManualKind } from "./manuals";

/** The kinds of part the person can add. */
export type AddedKind = "cooler" | "fans" | "case" | "drive" | "psu" | "other";

/** One part as the person named it. */
export interface PartEdit {
  /** The name to show, like "Noctua NH-D15" or "Samsung 970 EVO Plus 1TB". */
  name?: string;
  /** For a part Rig didn't read: what kind it is. */
  kind?: AddedKind;
}

/**
 * By part: a key of PC.parts ("motherboard", "gpu", "case"), "cooler" for the processor's cooler, "drive:<model>" for a
 * drive by the model Rig read, or "added:<slug>" for another part the person added.
 */
export type PartEdits = Record<string, PartEdit>;

/** Each kind the person can add: its label on screen and the kind of manual it has. */
export const addedKinds: { kind: AddedKind; label: string; manual: ManualKind }[] = [
  { kind: "cooler", label: "CPU cooler", manual: "cooler" },
  { kind: "fans", label: "Case fans", manual: "other" },
  { kind: "case", label: "Case", manual: "case" },
  { kind: "drive", label: "Drive", manual: "storage" },
  { kind: "psu", label: "Power supply", manual: "psu" },
  { kind: "other", label: "Other", manual: "other" },
];

/** The kind a part's key stands for, where the key says. */
export function editKind(key: string, edit?: PartEdit): AddedKind | undefined {
  if (edit?.kind) return edit.kind;
  if (key === "cooler" || key === "case" || key === "psu") return key;
  if (key.startsWith("drive:")) return "drive";
  return undefined;
}

