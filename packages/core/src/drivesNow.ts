// Each drive inside the PC as it is now, for the Storage close-up: where it sits, its temperature against the heat it
// slows down at, its life left, and the PCI Express link an NVMe drive runs on against the best it can use.
import { placeDrives, type BoardShape } from "./build";
import type { DriveMap, PciLink } from "./model";

export interface DriveNow {
  /** Its place in the storage map's list, so the close-up can open the same drive there. */
  index: number;
  model: string;
  /** A name that fits a line: "990 PRO 2 TB", or "4 TB hard drive" for a model code like ST4000DM004. */
  short: string;
  media: DriveMap["media"];
  /** "M2_1", or "Drive bay". Missing without a board layout. */
  slot?: string;
  /** Windows doesn't say which M.2 slot each drive is in, so with two or more the slots are the order boards fill. */
  slotGuessed?: boolean;
  temp?: number;
  /** The temperature it slows itself down near, °C. */
  limit: number;
  lifeLeft?: number;
  link?: DriveLink;
}

export interface DriveLink {
  /** "PCIe 4.0 x4". */
  text: string;
  /** What it runs below: the generation ("PCIe 3.0 of 4.0") or the lanes ("x2 of x4"). */
  slow?: { now: string; best: string; why: string };
}

/** Where drives slow themselves down: NVMe near 80°C, SATA SSDs near 70°C; hard drives wear faster past 60°C. */
const LIMIT: Record<DriveMap["media"], number> = { nvme: 80, ssd: 70, hdd: 60, unknown: 70 };

const MAKERS = /^(samsung|western digital|wdc|wd|crucial|kingston|seagate|sk ?hynix|micron|sabrent|corsair|adata|xpg|teamgroup|team|toshiba|kioxia|intel|lexar|pny|solidigm|hp|msi|gigabyte|patriot|silicon power)\b[\s_-]*/i;
const gb = (n: number) => (n >= 1000 ? `${+(n / 1000).toFixed(1)} TB` : `${Math.round(n)} GB`);
const kind: Record<DriveMap["media"], string> = { nvme: "NVMe SSD", ssd: "SSD", hdd: "hard drive", unknown: "drive" };

/** A drive's name without its maker, the word SSD or its size; a bare model code becomes its size and kind. */
export function shortDriveName(d: Pick<DriveMap, "model" | "sizeGb" | "media">) {
  const rest = d.model.replace(MAKERS, "").replace(/\b(ssd|nvme|m\.2)\b/gi, "").replace(/\b\d+(\.\d+)?\s?(tb|gb)\b/gi, "").replace(/\s+/g, " ").trim();
  const code = !rest.includes(" ") && /\d/.test(rest) && rest.length >= 8;
  if (!rest || code) return `${gb(d.sizeGb)} ${kind[d.media]}`;
  return d.sizeGb ? `${rest} ${gb(d.sizeGb)}` : rest;
}

const pcie = (gen: number) => `PCIe ${gen}.0`;

/** The link in words, and what it runs below when it does: a lower generation first, then fewer lanes. */
export function driveLink(link: PciLink, name: string): DriveLink {
  const text = [link.gen ? pcie(link.gen) : "PCIe", `x${link.lanes}`].join(" ");
  if (link.gen && link.maxGen && link.gen < link.maxGen) {
    return { text, slow: { now: pcie(link.gen), best: `${link.maxGen}.0`,
      why: `${name} runs at ${pcie(link.gen)} but can run at ${pcie(link.maxGen)}, so it reads and loads slower than it could. The slot it's in is the usual reason: a board's first M.2 slot is most often its fastest.` } };
  }
  if (link.lanes < link.maxLanes) {
    return { text, slow: { now: `x${link.lanes}`, best: `x${link.maxLanes}`,
      why: `${name} runs on ${link.lanes} ${link.lanes === 1 ? "lane" : "lanes"} but can use ${link.maxLanes}. That's usual where the board shares lanes between slots, and it halves how fast the drive can read.` } };
  }
  return { text };
}

/** The drives inside the PC, in the storage map's order, each placed on the board when there's a layout. */
export function drivesNow(drives: readonly DriveMap[], board?: BoardShape): DriveNow[] {
  const inside = drives.map((d, index) => ({ d, index })).filter(({ d }) => !d.external && d.model !== "Other drives");
  const places = board ? placeDrives(inside.map(({ d, index }) => ({ ...d, index })), board) : [];
  const nvme = inside.filter(({ d }) => d.media === "nvme").length;
  const m2 = board?.items.filter((i) => i.kind === "m2").length ?? 0;
  return inside.map(({ d, index }) => {
    const at = places.find((p) => p.drive.index === index)?.at;
    const short = shortDriveName(d);
    return {
      index, model: d.model, short, media: d.media, limit: LIMIT[d.media],
      ...(at ? { slot: at.kind === "m2" ? at.slot.name || "M.2 slot" : "Drive bay" } : {}),
      ...(at?.kind === "m2" && nvme > 1 && m2 > 1 ? { slotGuessed: true } : {}),
      ...(d.temp != null ? { temp: d.temp } : {}),
      ...(d.lifeLeft != null ? { lifeLeft: d.lifeLeft } : {}),
      ...(d.link ? { link: driveLink(d.link, short) } : {}),
    };
  });
}
