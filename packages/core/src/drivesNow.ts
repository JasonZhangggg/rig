// Each drive inside the PC as it is now, for the Storage close-up: where it sits, its temperature against the heat it
// slows down at, its life left, and the PCI Express link an NVMe drive runs on against the best it can use.
import { driveSize } from "./driveName";
import { placeDrives, type BoardShape } from "./build";
import { DRIVE_SLOWS } from "./diagnose";
import type { DriveMap, PciLink } from "./model";

/** Where a drive past the board's M.2 slots sits, said as the guess it is. */
export const OFF_BOARD = "probably on a card";

export interface DriveNow {
  /** Its place in the storage map's list, so the close-up can open the same drive there. */
  index: number;
  model: string;
  /** A name that fits a line: "990 PRO 2 TB", or "4 TB hard drive" for a model code like ST4000DM004. */
  short: string;
  media: DriveMap["media"];
  /** "M2_1", "Drive bay" for a SATA drive, or "probably on a card" past the board's own slots. Missing without a known board layout. */
  slot?: string;
  /** More NVMe drives than the board has slots: this one is somewhere else, most likely an adapter card. */
  offBoard?: true;
  /** Windows doesn't say which M.2 slot a drive is in, so with two or more slots, or more drives than slots, the slot is the order boards fill. */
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
  /** The drive could go faster, but no slot on this board could: nothing to do about it. */
  top?: true;
}

/** Where drives slow themselves down or wear faster: the same table the alerts and Part by part use. */
const LIMIT: Record<DriveMap["media"], number> = DRIVE_SLOWS;

const MAKERS = /^(samsung|western digital|wdc|wd|crucial|kingston|seagate|sk ?hynix|micron|sabrent|corsair|adata|xpg|teamgroup|team|toshiba|kioxia|intel|lexar|pny|solidigm|hp|msi|gigabyte|patriot|silicon power|sandisk|hgst|hitachi|transcend|netac|inland|apacer|verbatim|lenovo|acer|hikvision|fanxiang|kingspec)\b[\s_-]*/i;
const kind: Record<DriveMap["media"], string> = { nvme: "NVMe SSD", ssd: "SSD", hdd: "hard drive", unknown: "drive" };

/** A drive's name without its maker, the word SSD or its size; a bare model code becomes its size and kind. */
export function shortDriveName(d: Pick<DriveMap, "model" | "soldGb" | "media">) {
  const rest = d.model.replace(MAKERS, "").replace(/\b(sata ssd|ssd|nvme|m\.2|hard drive|drive)\b/gi, "").replace(/\b\d+(\.\d+)?\s?(tb|gb)\b/gi, "").replace(/\s+/g, " ").trim();
  const code = !rest.includes(" ") && /\d/.test(rest) && rest.length >= 8;
  if (!rest || code) return `${driveSize(d.soldGb ?? 0)} ${kind[d.media]}`;
  return d.soldGb ? `${rest} ${driveSize(d.soldGb)}` : rest;
}

/** Boards whose chipset and the processors made for it run PCIe 3.0 at most, by the chipset in their name: Intel's 100 to 300 series, AMD's 300 and 400 series and A520. */
const GEN3_BOARD = /(?:^|[^A-Z0-9])(?:[HB]110|[HBQZ]1[57]0|[HBQZ]2[57]0|B365|[HBQZ]3[1679]0|[ABX]3[257]0|[BX]4[57]0|A520|X[23]99)(?![0-9])/i;

/** The fastest PCI Express generation any M.2 slot on the board runs, when Rig knows: from its slots' own record, else its chipset. */
export function boardDriveGen(board: Pick<BoardShape, "model" | "items"> | undefined): number | undefined {
  const gens = (board?.items ?? []).filter((i) => i.kind === "m2").map((i) => i.spec?.gen);
  if (gens.length && gens.every((g) => g != null)) return Math.max(...(gens as number[]));
  return board && GEN3_BOARD.test(board.model) ? 3 : undefined;
}

const pcie = (gen: number) => `PCIe ${gen}.0`;

/**
 * The link in words, and what it runs below when it does: a lower generation, fewer lanes, or both. slotGen is the
 * fastest generation the slot it's in runs, when the board says: a drive faster than its slot is already at its best.
 * boardGen is the fastest any of the board's slots runs, so a drive with nowhere faster to go isn't called slow.
 */
export function driveLink(link: PciLink, name: string, slotGen?: number, boardGen?: number): DriveLink {
  const text = [link.gen ? pcie(link.gen) : "PCIe", `x${link.lanes}`].join(" ");
  const holds = slotGen ?? boardGen;
  const bestGen = link.maxGen && holds ? Math.min(link.maxGen, holds) : link.maxGen;
  const gen = !!(link.gen && bestGen && link.gen < bestGen);
  const lanes = link.lanes < link.maxLanes;
  const slower = "so it reads and loads slower than it could";
  if (gen && lanes) {
    return { text, slow: { now: text, best: `${bestGen}.0 x${link.maxLanes}`,
      why: `${name} runs at ${pcie(link.gen!)} on ${link.lanes} ${link.lanes === 1 ? "lane" : "lanes"}, though it can use ${pcie(bestGen!)} on ${link.maxLanes}, ${slower}.` } };
  }
  if (gen) {
    return { text, slow: { now: pcie(link.gen!), best: `${bestGen}.0`,
      why: `${name} runs at ${pcie(link.gen!)}, though ${slotGen ? "it and its slot" : "it"} can run at ${pcie(bestGen!)}, ${slower}.${slotGen ? "" : " A slower M.2 slot is the usual reason."}` } };
  }
  if (lanes) {
    return { text, slow: { now: `x${link.lanes}`, best: `x${link.maxLanes}`,
      why: `${name} runs on ${link.lanes} ${link.lanes === 1 ? "lane" : "lanes"} of its ${link.maxLanes}, ${slower}. Boards often share lanes between slots.` } };
  }
  return { text, ...(link.gen && link.maxGen && boardGen && link.gen < link.maxGen && link.gen >= boardGen ? { top: true as const } : {}) };
}

/**
 * The drives inside the PC, in the storage map's order, each placed on the board when Rig knows the board's layout.
 * Only the board's own slots are named: a drive past them is probably on a card, and on a board Rig only guessed none has a slot. Two drives of
 * the same model can't be told apart in Windows' temperature readings, so neither gets one.
 */
export function drivesNow(drives: readonly DriveMap[], board?: BoardShape): DriveNow[] {
  const known = board && board.source !== "generic" && board.source !== "estimated" ? board : undefined;
  const inside = drives.map((d, index) => ({ d, index })).filter(({ d }) => !d.external && d.model !== "Other drives");
  const places = known ? placeDrives(inside.map(({ d, index }) => ({ ...d, index })), known) : [];
  const fastest = boardDriveGen(known ?? (board && { model: board.model, items: [] }));
  const m2 = known?.items.filter((i) => i.kind === "m2").length ?? 0;
  const nvme = inside.filter(({ d }) => d.media === "nvme").length;
  const same = (d: DriveMap) => inside.filter((x) => x.d.model === d.model).length > 1;
  const rows = inside.map(({ d, index }) => {
    const at = places.find((p) => p.drive.index === index)?.at;
    const slot = at?.kind === "m2" ? (known!.items.includes(at.slot) ? at.slot : undefined) : undefined;
    const bay = at?.kind === "bay" && d.media !== "nvme";
    const off = !!known && m2 > 0 && d.media === "nvme" && !slot;
    const short = shortDriveName(d);
    return {
      index, model: d.model, short, media: d.media, limit: LIMIT[d.media],
      ...(slot ? { slot: slot.name || "M.2 slot" } : bay ? { slot: "Drive bay" } : off ? { slot: OFF_BOARD, offBoard: true } : {}),
      ...((slot && (m2 > 1 || nvme > m2)) || off ? { slotGuessed: true } : {}),
      ...(d.temp != null && !same(d) ? { temp: d.temp } : {}),
      ...(d.lifeLeft != null ? { lifeLeft: d.lifeLeft } : {}),
      ...(d.link ? { link: driveLink(d.link, short, slot?.spec?.gen, fastest) } : {}),
    } as DriveNow;
  });
  // Two lines that read the same say where each sits, so a check under them says which drive it means.
  return rows.map((r, i) => {
    const twin = rows.filter((x) => x.short === r.short).length > 1;
    if (!twin) return r;
    const short = `${r.short} ${r.slot && r.slot !== "Drive bay" && !r.offBoard ? `in ${r.slot}` : `(drive ${i + 1})`}`;
    return { ...r, short, ...(r.link ? { link: driveLink(drives[r.index].link!, short, (known?.items.find((x) => x.name === r.slot))?.spec?.gen, fastest) } : {}) };
  });
}
