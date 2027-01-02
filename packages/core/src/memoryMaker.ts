// Who made a memory stick, in a name people know. Windows often reports the stick's maker as a JEDEC code ("04CD",
// "029E"), "Unknown" or nothing at all; the part number usually says it anyway.

/** JEDEC maker codes as Windows reports them: the bank's continuation byte and the maker's byte, or the byte alone. */
const JEDEC: Record<string, string> = {
  "80CE": "Samsung", "CE": "Samsung",
  "80AD": "SK hynix", "AD": "SK hynix",
  "802C": "Micron", "2C": "Micron",
  "859B": "Crucial", "9B": "Crucial",
  "04CD": "G.Skill", "CD": "G.Skill",
  "029E": "Corsair", "9E": "Corsair",
  "0198": "Kingston", "98": "Kingston",
  "04EF": "TeamGroup", "EF": "TeamGroup",
  "04CB": "ADATA", "CB": "ADATA",
};

/** Part number prefixes that name the maker. */
const PARTS: [RegExp, string][] = [
  [/^CM[A-Z]/, "Corsair"],
  [/^F[345]-\d/, "G.Skill"],
  [/^(KF|KHX|KVR|KCP|KSM)\d/, "Kingston"],
  [/^(CT|BL[SETM]?)\d/, "Crucial"],
  [/^M[34]\d\d[A-Z0-9]/, "Samsung"],
  [/^HM[A-Z]/, "SK hynix"],
  [/^MT[A-Z]\d/, "Micron"],
  [/^(TED|TF\d|TLZ|TDP|FF\d)/, "TeamGroup"],
  [/^A[XD][45]/, "ADATA"],
  [/^(PSD|PV[SE]|PVB)\d/, "Patriot"],
];

/** The stick's maker by name, or undefined when neither Windows nor the part number says. */
export function memoryMaker(m: { manufacturer?: string | null; partNumber?: string | null }): string | undefined {
  const raw = (m.manufacturer ?? "").trim();
  // A code: hex digits only, maybe padded with zeros ("CE00000000000000").
  const code = /^(0x)?[0-9a-f]+$/i.test(raw) ? raw.replace(/^0x/i, "").toUpperCase() : null;
  if (raw && !code && !/^(unknown|undefined|not available|n\/a|manufacturer\d*)$/i.test(raw)) return raw;
  const known = code ? JEDEC[code.replace(/(00)+$/, "")] : undefined;
  if (known) return known;
  const part = (m.partNumber ?? "").trim().toUpperCase();
  return PARTS.find(([re]) => re.test(part))?.[1];
}

/** A stick's part number as printed on it: Windows pads it with spaces, and says "Unknown" or zeros when the stick doesn't say. */
export function partNumberOf(raw?: string | null): string | undefined {
  const p = (raw ?? "").trim();
  return p && !/^(unknown|undefined|not available|n\/a|none|0+|partnum\d*|module ?part ?number\d*)$/i.test(p) ? p : undefined;
}
