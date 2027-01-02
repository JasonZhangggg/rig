// What the person told Rig about their parts: a better name for one Rig read (a drive Windows names by a raw id, a
// board or card named vaguely), and parts Rig can't see at all (a cooler, case fans, a case, a drive). Kept with the
// PC's name and picks (Identity.edits), so every device and the website show the same. The person's word always wins
// over what Rig reads, and taking it back shows what Rig read again.
//
// withPartEdits is pure and can run on a view more than once: what Rig read is kept on each part it renames
// (Part.detected), so the edits are applied to what Rig read every time, never on top of an earlier edit.

import type { DriveMap, Part, PC } from "./model";
import { cases, coolers } from "./build";
import { makerDomains } from "./makers";
import { makerName } from "./manualParts";
import { addedKinds, editKind, type AddedKind, type PartEdits } from "./partKinds";

export * from "./partKinds";

/** Parts every desktop has a row for, under their own key, though Rig may not read them. */
const ownKey: Partial<Record<AddedKind, string>> = { cooler: "cooler", case: "case", psu: "psu" };

const kindLabel = (k: AddedKind) => addedKinds.find((x) => x.kind === k)?.label ?? "Part";

/** Where a new part of this kind goes: its own row for a cooler, case or power supply, else a new "added:" key. */
export function addedKey(kind: AddedKind, name: string, edits: PartEdits = {}): string {
  const own = ownKey[kind];
  if (own && !edits[own]?.name) return own;
  const slug = `${kind} ${name}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || kind;
  let key = `added:${slug}`;
  for (let n = 2; edits[key]; n++) key = `added:${slug}-${n}`;
  return key;
}

/**
 * The maker and model in a name the person typed. A name that starts with the maker Rig read keeps it ("MSI Z370-A
 * PRO"); one that starts with a maker Rig knows takes that one ("ASUS DUAL RTX 4070 OC" on a card Windows says NVIDIA
 * made, "Fractal Design North"); otherwise the maker Rig read stays, or the first word when Rig read none ("Montech AIR 903").
 */
export function makerAndModel(name: string, known?: string): { maker?: string; model: string } {
  const n = name.replace(/\s+/g, " ").trim();
  const words = n.split(" ");
  const short = known ? makerName(known) : "";
  if (short && n.toLowerCase().startsWith(`${short.toLowerCase()} `)) return { maker: known, model: n.slice(short.length + 1) };
  // A maker's name can take more than one word: "Fractal Design North", "be quiet! Pure Power 12 M".
  for (let n = Math.min(3, words.length - 1); n >= 1; n--) {
    const maker = words.slice(0, n).join(" ");
    if (makerDomains(maker)) return { maker, model: words.slice(n).join(" ") };
  }
  if (known) return { maker: known, model: n };
  return words.length > 1 ? { maker: words[0], model: words.slice(1).join(" ") } : { model: n };
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The cooler in Rig's list a typed name means, so the 3D view draws it: "noctua nh d15 chromax" is the NH-D15. */
export function coolerIdFor(name: string): string | undefined {
  const n = ` ${plain(name)} `;
  // The longest name that fits: "Liquid Freezer III 360 A-RGB" holds the plain one's name too.
  return Object.entries(coolers).filter(([, c]) => n.includes(` ${plain(c.model)} `) || n.includes(` ${plain(c.model.replace(/^\S+\s/, ""))} `))
    .sort(([, a], [, b]) => b.model.length - a.model.length)[0]?.[0];
}

/** The case in Rig's list a typed name means. */
export function caseIdFor(name: string): string | undefined {
  const n = ` ${plain(name)} `;
  return Object.entries(cases).find(([, c]) => n.includes(` ${plain(c.model)} `) || n.includes(` ${plain(c.model.replace(/^\S+\s(Design\s)?/, ""))} `))?.[0];
}

/** What Rig read for a part, as it was before the person renamed it. */
const asRead = (p: Part): Part => {
  if (!p.detected) return p;
  const { detected, ...rest } = p;
  return { ...rest, name: detected.name, maker: detected.maker, model: detected.model };
};

const asReadDrive = (d: DriveMap): DriveMap => {
  if (d.detectedModel === undefined) return d;
  const { detectedModel, ...rest } = d;
  return { ...rest, model: detectedModel };
};

/** A part only the person named. */
function addedPart(kind: AddedKind, name: string): Part {
  const { maker, model } = makerAndModel(name);
  return { name, type: kindLabel(kind), modelSource: "generic", ...(maker ? { maker } : {}), model, specs: [["Model", name]], manual: [], added: true };
}

/** The PC as the person told Rig it is: their names on its parts, and the parts they added after the ones Rig read. */
export function withPartEdits<P extends Pick<PC, "parts" | "drives" | "edits">>(pc: P): P {
  const edits = pc.edits ?? {};
  const had = pc.parts;
  const touched = had && Object.values(had).some((p) => p.added || p.detected);
  const drivesTouched = pc.drives?.some((d) => d.detectedModel !== undefined);
  if (!Object.keys(edits).length && !touched && !drivesTouched) return pc;

  const parts: Record<string, Part> = {};
  for (const [k, p] of Object.entries(had ?? {})) if (!p.added) parts[k] = asRead(p);
  for (const [key, e] of Object.entries(edits)) {
    const name = e.name?.replace(/\s+/g, " ").trim();
    if (!name || key.startsWith("drive:")) continue;
    const p = parts[key];
    if (p) {
      const { maker, model } = makerAndModel(name, p.maker);
      parts[key] = { ...p, name, maker, model, detected: { name: p.name, maker: p.maker, model: p.model } };
      continue;
    }
    // A laptop has no cooler, case or power supply of its own to add; anything else the person names is added.
    const kind = editKind(key, e);
    if (kind && had) parts[key] = addedPart(kind, name);
  }

  // A drive renamed: its row on the storage map, and Storage when it's the one Windows runs from.
  const drives = pc.drives?.map((d) => {
    const read = asReadDrive(d);
    const name = edits[`drive:${read.model}`]?.name?.trim();
    return name ? { ...read, model: name, detectedModel: read.model } : read;
  });
  const system = drives?.find((d) => d.system && d.detectedModel !== undefined);
  if (system && parts.ssd && !edits.ssd?.name) {
    const p = parts.ssd;
    parts.ssd = { ...p, name: system.model, ...makerAndModel(system.model), detected: { name: p.name, maker: p.maker, model: p.model } };
  }
  return { ...pc, ...(had ? { parts } : {}), ...(drives ? { drives } : {}) };
}

/** True when the person renamed this part or added it. */
export const isEdited = (p: Part | undefined) => !!p && (!!p.detected || !!p.added);
