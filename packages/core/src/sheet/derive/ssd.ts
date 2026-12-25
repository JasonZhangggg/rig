// What Rig works out about a drive: one verdict on its health, what a SATA drive's own counters mean (smart.ts, the same
// reading as everywhere else in Rig), and how far it is through what its maker rated it for.

import type { Derive } from "../derive";
import { isNoValue, isTable, type NoValue, type UnitFacts } from "../model";
import drivesJson from "../../data/drives.json";
import { WEAR_LOW } from "../../diagnose";
import { decodeDriveModel, driveSize } from "../../driveName";
import { driveHealth, wearWords } from "../../drives";
import { badSpots, smartFacts, spotLines, type SmartFacts } from "../../smart";
import type { Disk, SmartAttribute } from "../../telemetry";

const num = (u: UnitFacts, id: string) => (typeof u.facts[id] === "number" ? (u.facts[id] as number) : undefined);
const text = (u: UnitFacts, id: string) => (typeof u.facts[id] === "string" ? (u.facts[id] as string) : undefined);
const none = (say: string): NoValue => ({ why: "unsupported", say });

/** Why there's no health table: the drive is asleep, admin rights are missing, or it's out of reach. */
const gap = (u: UnitFacts): NoValue | undefined => (isTable(u.facts["ssd.table"]) ? undefined : [u.facts["ssd.table"], u.facts["ssd.life"]].find(isNoValue));

/** A SATA drive's own counters, back from its table. The number is written in hex, as CrystalDiskInfo shows it. */
function attributes(u: UnitFacts): SmartAttribute[] | undefined {
  const t = u.facts["ssd.table"];
  if (u.kind !== "sata" || !isTable(t)) return undefined;
  return t.rows.map(([id, , current, worst, , raw]) => ({ id: parseInt(String(id), 16), current: Number(current), worst: Number(worst), raw: typeof raw === "number" ? raw : 0 }));
}

export const driveMedia = (u: UnitFacts): Disk["media"] => { const k = text(u, "ssd.kind"); return u.kind === "nvme" ? "nvme" : k === "SATA SSD" ? "ssd" : k === "Hard drive" ? "hdd" : "unknown"; };
const asDisk = (u: UnitFacts) => ({ model: text(u, "ssd.model") ?? u.name, media: driveMedia(u), smart: attributes(u) });

const smart = <K extends keyof SmartFacts>(u: UnitFacts, k: K, scale = 1) => { const v = smartFacts(asDisk(u))[k]; return v === undefined ? undefined : v * scale; };
/** A counter the log gives outright, or the maker's own SMART attribute for it. */
const life = (u: UnitFacts) => num(u, "ssd.life") ?? smart(u, "lifeLeft");
const written = (u: UnitFacts) => num(u, "ssd.written") ?? smart(u, "writtenTb", 1e12);
const hours = (u: UnitFacts) => num(u, "ssd.hours") ?? smart(u, "powerOnHours");

/**
 * How much more the flash takes than the PC writes. Crucial and Micron count the pages the PC and the drive itself
 * wrote (247 and 248), and give 1 + 248 / 247 as the figure (Micron's note TN-FD-23).
 */
function amplification(u: UnitFacts): number | NoValue | undefined {
  if (driveMedia(u) === "hdd") return none("Hard drives have no flash");
  if (u.kind === "nvme") return none("NVMe's own health log doesn't count it");
  const attrs = attributes(u);
  if (!attrs) return gap(u);
  const at = (id: number) => attrs.find((a) => a.id === id)?.raw ?? 0;
  if (decodeDriveModel(asDisk(u).model)?.maker !== "Crucial" || at(247) <= 0) return none("This drive's maker doesn't say how to read it");
  return 1 + at(248) / at(247);
}

interface Rated { name: string; gb: number; tbw: number; read: number; write: number; flash?: string; form?: string }
/** The maker's data sheet for this model and size, when Rig has it. */
function rated(u: UnitFacts): Rated | undefined {
  const model = text(u, "ssd.model") ?? u.name;
  if (/MEMPEK1J016GA/i.test(model)) return (drivesJson.drives as Rated[]).find((d) => d.name === "Intel Optane M10");
  const m = decodeDriveModel(model), name = m && `${m.maker} ${m.product ?? ""}`.toLowerCase().trim();
  return (drivesJson.drives as Rated[]).find((d) => d.name.toLowerCase() === name && m?.sizeGb != null && driveSize(m.sizeGb) === driveSize(d.gb));
}

/** Attribute numbers that mean the same on this drive as on a hard drive, from the makers' own lists (see smart.ts). */
const KNOWN: Record<string, number[]> = { Crucial: [5, 187, 197, 198, 199], Micron: [5, 187, 197, 198, 199], Samsung: [5, 187, 199], Intel: [5, 187, 199] };
const counter = (id: number, of?: keyof NonNullable<ReturnType<typeof badSpots>>) => (u: UnitFacts) => {
  const attrs = attributes(u), d = asDisk(u);
  if (!attrs) return gap(u);
  const a = attrs.find((x) => x.id === id);
  if (!a) return none("This drive doesn't count it");
  if (d.media === "hdd") return of ? (badSpots(d)?.[of] as number | undefined) : a.raw % 2 ** 32;
  return (KNOWN[decodeDriveModel(d.model)?.maker ?? ""] ?? [5, 199]).includes(id) ? a.raw % 2 ** 32 : none("This maker uses the number for something else");
};

function verdict(u: UnitFacts): { text: string; because: string } | undefined {
  const check = text(u, "ssd.selfCheck"), warning = text(u, "ssd.warning"), left = life(u), d = asDisk(u);
  const spots = badSpots(d) ?? undefined, errors = num(u, "ssd.mediaErrors");
  if (!check && left === undefined && !spots) return undefined;
  if (check === "It says it's failing") return { text: "It says it's failing", because: "The drive's own check. Copy what matters off it now" };
  if (warning && warning !== "None") return { text: "It reports a problem", because: `Its critical warning: ${warning.charAt(0).toLowerCase()}${warning.slice(1)}` };
  const v = driveHealth({ model: d.model, sizeGb: 0, media: d.media, status: check === "Passed" ? "healthy" : undefined, ...(left !== undefined ? { healthPercent: left } : {}), ...(spots ? { badSpots: spots } : {}), ...(errors ? { errors } : {}) });
  const lines = spots ? spotLines(spots) : [];
  const wear = left === undefined ? "" : wearWords(left)?.long ?? `${left}% of the writing it's rated for is left`;
  const because = v.sev !== "ok" && left !== undefined && left < WEAR_LOW ? wear
    : lines.length ? lines.join(", ")
    : errors ? `${errors.toLocaleString("en-US")} media and data errors`
    : [check === "Passed" ? "Its own check passed" : "", wear, spots ? "No bad spots" : ""].filter(Boolean).join(". ");
  return { text: left !== undefined ? `${v.text}, ${left}% life left` : v.text, because };
}

export const driveDerived: Derive = {
  "ssd.health": (u) => verdict(u)?.text ?? gap(u),
  "ssd.because": (u) => verdict(u)?.because ?? gap(u),
  "ssd.life": (u) => smart(u, "lifeLeft"),
  "ssd.hours": (u) => smart(u, "powerOnHours"),
  "ssd.cycles": (u) => smart(u, "powerCycles"),
  "ssd.unsafe": (u) => smart(u, "unsafeShutdowns"),
  "ssd.written": (u) => smart(u, "writtenTb", 1e12),
  "ssd.read": (u) => smart(u, "readTb", 1e12),
  "ssd.nand": (u) => { const x = amplification(u), w = written(u); return typeof x === "number" && w !== undefined ? w * x : isNoValue(x) ? x : gap(u); },
  "ssd.waf": (u) => { const x = amplification(u); return typeof x === "number" ? `${x.toFixed(1)} times` : x; },
  "ssd.perDay": (u) => { const w = written(u), h = hours(u); return w !== undefined && h ? w / Math.max(1, h / 24) : gap(u) ?? none("The drive doesn't count what's needed for it"); },
  "ssd.tbw": (u) => { const r = rated(u); return r ? r.tbw * 1e12 : driveMedia(u) === "hdd" ? none("Hard drives aren't rated this way") : undefined; },
  "ssd.tbwUsed": (u) => {
    const r = rated(u), w = written(u);
    if (r && w !== undefined) return Math.round((w / (r.tbw * 1e12)) * 1000) / 10;
    return driveMedia(u) === "hdd" ? none("Hard drives aren't rated this way") : !r ? { why: "nofigure" } : gap(u);
  },
  "ssd.ratedRead": (u) => { const r = rated(u); return r && `${r.read.toLocaleString("en-US")} MB/s`; },
  "ssd.ratedWrite": (u) => { const r = rated(u); return r && `${r.write.toLocaleString("en-US")} MB/s`; },
  "ssd.nandType": (u) => (driveMedia(u) === "hdd" ? none("Hard drives have no flash") : rated(u)?.flash),
  "ssd.form": (u) => rated(u)?.form,
  "ssd.genuine": (u) => {
    const code = /([0-9A-F]{4})\)?$/.exec(text(u, "ssd.controller") ?? "")?.[1];
    if (u.kind !== "nvme" || decodeDriveModel(asDisk(u).model)?.maker !== "Samsung") return none("Only checked for Samsung's NVMe drives");
    return code ? code === "144D" : gap(u);
  },
  "ssd.moved": counter(5, "moved"),
  "ssd.waiting": counter(197, "waiting"),
  "ssd.unreadable": counter(198, "unreadable"),
  "ssd.failedReads": counter(187, "failedReads"),
  "ssd.crc": counter(199),
};
