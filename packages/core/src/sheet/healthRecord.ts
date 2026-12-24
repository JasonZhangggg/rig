// A drive's health table as its page draws it, CrystalDiskInfo's with a plain sentence for each counter. What the
// counters mean is in smart.ts. A row is marked only past the drive's own limit, never by a guess of Rig's.

import { nvmeMeanings, smartFigure, smartMeaning } from "../smart";
import { isNoValue, isTable, type UnitFacts } from "./model";
import { driveMedia } from "./derive/ssd";
import { factOf, factWords } from "./sheet";

export interface HealthRow {
  /** The counter's number as drives and other tools write it: "05", "CA". */
  id: string;
  name: string;
  value: string;
  /** The bytes as the drive sent them, in hex. Missing from older helpers. */
  raw?: string;
  /** SATA only: the drive's own mark now, its worst ever, and the limit it judges itself by. */
  now?: number; worst?: number; limit?: number;
  says: string;
  tone?: "look" | "bad";
}
export interface HealthRecord { kind: "nvme" | "sata"; rows: HealthRow[] }

const UNKNOWN = "The maker doesn't say what this is.";
const num = (v: unknown) => (typeof v === "number" ? v : undefined);
const percent = (v: unknown) => (typeof v === "string" ? parseInt(v, 10) : NaN);

/** The table, or why there is none. It's read twice a day: `heat` is the drive's temperature now, in °C, where a sensor has it. */
export function healthRecord(u: UnitFacts, heat?: number): HealthRecord | { say: string } {
  const t = u.facts["ssd.table"];
  if (!isTable(t)) return { say: isNoValue(t) && t.say ? t.say : "This drive gives no health table" };
  const at = (name: string) => t.cols.indexOf(name);
  const rawCol = at("Raw value"), days = (h: number) => (h >= 48 ? `About ${Math.round(h / 24).toLocaleString("en-US")} days in all.` : undefined);
  const raw = (r: (typeof t.rows)[number]) => (rawCol >= 0 && r[rawCol] != null ? { raw: String(r[rawCol]) } : {});

  if (u.kind === "nvme") {
    const cell = (id: string) => t.rows.find((r) => r[0] === id)?.[2];
    const warnAt = num(factOf(u, "ssd.warnAt")), critAt = num(factOf(u, "ssd.critAt")), rated = num(factOf(u, "ssd.tbw"));
    const tone = (id: number, v: unknown): HealthRow["tone"] => {
      const n = percent(v);
      if (id === 0x01) return v && v !== "00h" ? "bad" : undefined;
      if (id === 0x02) return critAt && n >= critAt ? "bad" : warnAt && n >= warnAt ? "look" : undefined;
      if (id === 0x03) return n < percent(cell("04")) ? "bad" : undefined;
      if (id === 0x05) return n >= 100 ? "look" : undefined;
      return id === 0x0e && num(v) ? "look" : undefined;
    };
    return {
      kind: "nvme",
      rows: t.rows.map((r) => {
        const id = parseInt(String(r[0]), 16), v = id === 0x02 && heat !== undefined ? `${Math.round(heat)}°C` : r[2], n = num(v), m = nvmeMeanings[id];
        // The log counts data in units of 1,000 blocks of 512 bytes.
        const data = id === 0x06 || id === 0x07, mark = tone(id, v);
        const says = id === 0x02 && warnAt ? `Too warm at ${warnAt}°C${critAt ? `, critical at ${critAt}°C` : ""}.`
          : id === 0x07 && rated ? `Writing wears it. ${factWords(rated, "bytes")} is covered.`
          : id === 0x0c && n !== undefined ? days(n) : undefined;
        return {
          id: String(r[0]), name: data ? (id === 0x06 ? "Data read" : "Data written") : m?.name ?? String(r[1]),
          value: n === undefined ? String(v ?? "Not given") : data ? factWords(n * 512000, "bytes") : factWords(n, "count"),
          ...raw(r), says: says ?? m?.says ?? UNKNOWN, ...(mark ? { tone: mark } : {}),
        };
      }),
    };
  }

  const d = { model: typeof u.facts["ssd.model"] === "string" ? u.facts["ssd.model"] : u.name, media: driveMedia(u) };
  return {
    kind: "sata",
    rows: t.rows.map(([hex, name, now, worst, limit, value, ...more]) => {
      const m = smartMeaning(d, parseInt(String(hex), 16)), n = num(value);
      const f = n === undefined ? undefined : smartFigure(n, m?.raw);
      const own = String(name) === "The maker's own";
      // A drive calls a counter failed once its mark is at the limit or under it. A limit of 0 never fails (SFF-8035i).
      const lim = num(limit), past = (x: unknown) => !!lim && num(x) !== undefined && (x as number) <= lim;
      return {
        id: String(hex), name: m?.name ?? (own ? "Known only to the maker" : String(name)),
        value: (m?.name ?? name) === "Temperature" && heat !== undefined ? `${Math.round(heat)}°C` : f?.used ? `${f.n}% used` : f ? factWords(f.n, f.bytes ? "bytes" : "count") : String(value ?? "Not given"),
        ...raw([hex, name, now, worst, limit, value, ...more]),
        ...(num(now) !== undefined ? { now: num(now) } : {}), ...(num(worst) !== undefined ? { worst: num(worst) } : {}), ...(lim !== undefined ? { limit: lim } : {}),
        says: (f?.hours ? days(f.n) : undefined) ?? m?.says ?? (own ? UNKNOWN : "This maker may count something else here."),
        ...(past(now) ? { tone: "bad" as const } : past(worst) ? { tone: "look" as const } : {}),
      };
    }),
  };
}
