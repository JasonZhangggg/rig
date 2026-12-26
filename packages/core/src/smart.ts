// What a SATA drive's own SMART attributes say, in plain facts with units. The helper sends the attributes raw
// (Disk.smart); what each one means depends on the drive's maker, so only meanings Rig knows for sure are read, and an
// attribute that means different things on different drives is left out rather than guessed.

import { diskKey } from "./driveName";
import type { BadSpots, Disk, Inventory, SmartAttribute } from "./telemetry";

export interface SmartFacts {
  /** Life left in percent, from the drive's own wear attribute. */
  lifeLeft?: number;
  /** Data the PC wrote to it and read from it, in TB (10^12 bytes). */
  writtenTb?: number;
  readTb?: number;
  powerOnHours?: number;
  /** Times it was turned on. */
  powerCycles?: number;
  /** Times it lost power without shutting down first. */
  unsafeShutdowns?: number;
}

type Maker = "crucial" | "samsung" | "intel";

/** The maker, from the start of the model string, for the makers whose attributes Rig reads. */
function makerOf(model: string): Maker | null {
  const m = model.trim();
  if (/^(crucial|micron)\b|^CT\d{3,4}[A-Z]|^MTFD/i.test(m)) return "crucial";
  if (/^samsung\b/i.test(m)) return "samsung";
  if (/^intel\b/i.test(m)) return "intel";
  return null;
}

/** Where each maker keeps life left (a normalized value counting down from 100), and how it counts data. */
const byMaker: Record<Maker, { life: number; written?: [id: number, bytes: number]; read?: [id: number, bytes: number]; unsafe?: number }> = {
  // Crucial and Micron: 202 Percent Lifetime Remaining, 246 host sectors written, 174 unexpected power loss count.
  crucial: { life: 202, written: [246, 512], unsafe: 174 },
  // Samsung: 177 Wear Leveling Count, 241 and 242 total sectors written and read.
  samsung: { life: 177, written: [241, 512], read: [242, 512] },
  // Intel: 233 Media Wearout Indicator, 241 and 242 in units of 32 MiB.
  intel: { life: 233, written: [241, 32 * 1024 * 1024], read: [242, 32 * 1024 * 1024] },
};

/** "SSD Life Left" on many other SSDs (Kingston, ADATA, Transcend and others). On some hard drives it's a temperature, so SSDs only. */
const LIFE_ANY_SSD = 231;

const MAX_HOURS = 24 * 365 * 25;
const MAX_COUNT = 10_000_000;
const MAX_TB = 100_000;

/** The counter's low four bytes: some drives keep other figures in the top two. */
const low32 = (raw: number) => raw % 2 ** 32;
const within = (n: number, max: number) => (Number.isFinite(n) && n >= 0 && n <= max ? n : undefined);
const tb = (bytes: number) => within(Math.round((bytes / 1e12) * 10) / 10, MAX_TB);

export function smartFacts(d: Pick<Disk, "model" | "media" | "smart">): SmartFacts {
  const attrs = d.smart ?? [];
  if (!attrs.length) return {};
  const at = (id: number): SmartAttribute | undefined => attrs.find((a) => a.id === id);
  const maker = makerOf(d.model);
  const rules = maker ? byMaker[maker] : null;
  const out: SmartFacts = {};

  const hours = at(9);
  if (hours) out.powerOnHours = within(low32(hours.raw), MAX_HOURS);
  const cycles = at(12);
  if (cycles) out.powerCycles = within(low32(cycles.raw), MAX_COUNT);
  // 192 is "power-off retract count" on hard drives, which also counts other things, so only a maker's own counter is read.
  const unsafe = rules?.unsafe != null ? at(rules.unsafe) : undefined;
  if (unsafe) out.unsafeShutdowns = within(low32(unsafe.raw), MAX_COUNT);

  if (d.media !== "hdd") {
    const life = [rules ? at(rules.life) : undefined, d.media === "ssd" ? at(LIFE_ANY_SSD) : undefined].find((a) => a && a.current >= 1 && a.current <= 100);
    if (life) out.lifeLeft = life.current;
    if (rules?.written && at(rules.written[0])) out.writtenTb = tb(at(rules.written[0])!.raw * rules.written[1]);
    if (rules?.read && at(rules.read[0])) out.readTb = tb(at(rules.read[0])!.raw * rules.read[1]);
  }
  for (const k of Object.keys(out) as (keyof SmartFacts)[]) if (out[k] === undefined) delete out[k];
  return out;
}

// ----- Hard drives: spots that went bad -----

/** Some makers keep two more figures in the counter's upper words, so a count past 16 bits there is read from the lowest one. */
const count = (a: SmartAttribute | undefined) => {
  if (!a) return 0;
  const n = low32(a.raw);
  return within(n > 0xffff ? n % 2 ** 16 : n, MAX_COUNT) ?? 0;
};

/**
 * A hard drive's counts of bad spots: 5 moved, 197 waiting, 198 unreadable, 187 reads given up on. These mean the same on
 * Seagate, WD, Toshiba and HGST drives, and are the ones Backblaze flags failing drives by
 * (https://www.backblaze.com/blog/hard-drive-smart-stats/). SSDs use some of these numbers for other things, so they're
 * left out. Undefined where the drive gives none of them.
 */
export function badSpots(d: Pick<Disk, "media" | "smart">): BadSpots | undefined {
  if (d.media !== "hdd") return undefined;
  const at = (id: number) => d.smart?.find((a) => a.id === id);
  if (![5, 187, 197, 198].some((id) => at(id))) return undefined;
  return { moved: count(at(5)), waiting: count(at(197)), unreadable: count(at(198)), failedReads: count(at(187)) };
}

/** From this many moved spots, a drive that isn't getting worse is still worth keeping an eye on. A few are normal with age. */
export const MOVED_MANY = 50;
/** From this many spots it can't read, a hard drive is most likely failing. One or two can clear once written over. */
const UNREADABLE_MANY = 10;
/** From this many new spots it can't read in a month, or any new one on top of older ones, it's getting worse. */
const UNREADABLE_NEW = 3;
/** From this many newly moved spots in a month, a drive is getting worse. Fewer count only when they came on more than one day. */
const MOVED_NEW = 5;

/**
 * What a hard drive's bad spots come to: "failing" and "backup" are for now, "watch" is quiet, null is fine. Spots it
 * can't read mean files may already be lost there. Moved ones are dealt with, so on their own they matter only once they
 * keep coming. New failed reads never make it "failing": Windows tries one bad spot many times, and each try counts.
 */
export function spotsVerdict(b: BadSpots | undefined): "failing" | "backup" | "watch" | null {
  if (!b) return null;
  const bad = Math.max(b.waiting, b.unreadable), g = b.grew;
  if (bad >= UNREADABLE_MANY) return "failing";
  if (bad > 0) return g && (g.waiting >= UNREADABLE_NEW || (g.waiting > 0 && bad > g.waiting) || g.moved >= MOVED_NEW) ? "failing" : "backup";
  if (g && (g.moved >= MOVED_NEW || (g.moved + g.failedReads > 0 && g.days > 1))) return "backup";
  return b.moved >= MOVED_MANY || b.failedReads > 0 || g ? "watch" : null;
}

const n = (x: number) => x.toLocaleString("en-US");
const lastDays = (t: number, now: number) => { const d = Math.max(1, Math.round((now - t) / 864e5)); return d === 1 ? "in the last day" : `in the last ${d} days`; };
const spots = (x: number) => `${n(x)} ${x === 1 ? "spot" : "spots"}`;

/** A few new spots that aren't worth a warning yet, in one line: "1 spot went bad in the last 5 days". Null with none. */
export function newSpots(b: BadSpots, now = Date.now()): string | null {
  return b.grew?.moved ? `${spots(b.grew.moved)} went bad ${lastDays(b.grew.since, now)}` : null;
}

/** The counts in plain lines, the ones that are 0 left out: "96 spots it can't read", "1,840 moved to spare room". */
export function spotLines(b: BadSpots, now = Date.now()): string[] {
  const bad = Math.max(b.waiting, b.unreadable);
  return [
    ...(bad ? [`${spots(bad)} it can't read`] : []),
    ...(b.moved ? [`${spots(b.moved)} went bad and were moved to spare room`.replace("1 spot went bad and were", "1 spot went bad and was")] : []),
    ...(b.failedReads ? [`${n(b.failedReads)} ${b.failedReads === 1 ? "read" : "reads"} it gave up on over its life`] : []),
    ...(b.grew ? [`${n(b.grew.moved + b.grew.waiting + b.grew.failedReads)} new ${lastDays(b.grew.since, now)}`] : []),
  ];
}

/** One day's counts of one drive: when, then moved, waiting and failedReads. */
export type SpotDay = [t: number, moved: number, waiting: number, failedReads: number];
export type SpotLog = Record<string, SpotDay[]>;
const DAY = 864e5;
/** How far back a count is compared, so spots that came long ago and stopped don't stay a warning. */
const SPOT_WINDOW = 31 * DAY;

/**
 * Keeps one reading a day of each hard drive's bad spots and fills in how many are new. `log` is what was kept before.
 * Moved spots and failed reads only ever go up, so a lower count is another drive of the same model: it starts again.
 * Two drives of one model are told apart only by Windows' disk number, which can change: when one's count drops as the
 * other's rises they traded places, and both start again. A drive that's gone is forgotten after a month.
 */
export function spotHistory(inv: Inventory, log: SpotLog, now: number): { inv: Inventory; log: SpotLog; changed: boolean } {
  let changed = false;
  const next: SpotLog = {};
  for (const [key, days] of Object.entries(log)) {
    const kept = days.filter(([t]) => t <= now && now - t < SPOT_WINDOW);
    if (kept.length) next[key] = kept; else changed = true;
  }
  const seen = inv.disks.filter((d) => d.badSpots).map((d) => {
    const b = d.badSpots!;
    return { model: d.model, key: diskKey(inv.disks, d), at: [now, b.moved, Math.max(b.waiting, b.unreadable), b.failedReads] as SpotDay };
  });
  for (const model of new Set(seen.filter((d) => d.key !== d.model).map((d) => d.model))) {
    // From when there was only one of them, and it can't be said which.
    if (next[model]) { delete next[model]; changed = true; }
    const twins = seen.filter((d) => d.model === model && next[d.key]);
    const moves = (up: 1 | -1) => twins.filter((d) => { const last = next[d.key][next[d.key].length - 1]; return [1, 2, 3].some((i) => (d.at[i] - last[i]) * up > 0); });
    const fell = moves(-1), rose = moves(1);
    if (fell.some((d) => rose.some((x) => x !== d))) for (const d of twins) delete next[d.key];
  }
  const grewOf = ({ key, at }: (typeof seen)[number]): BadSpots["grew"] => {
    let days = next[key] ?? [];
    if (days.some((d) => d[1] > at[1] || d[3] > at[3])) days = [];
    const dayOf = (d: SpotDay) => new Date(d[0]).toDateString();
    if (!days.length || dayOf(days[days.length - 1]) !== dayOf(at)) { days = [...days, at]; changed = true; }
    next[key] = days;
    const first = days[0], all = [...days, at];
    const rose = new Set(all.filter((d, i) => i > 0 && [1, 2, 3].some((k) => d[k] > all[i - 1][k])).map(dayOf));
    const grew = { moved: at[1] - first[1], waiting: Math.max(0, at[2] - first[2]), failedReads: at[3] - first[3], since: first[0], days: rose.size };
    return grew.moved + grew.waiting + grew.failedReads > 0 ? grew : undefined;
  };
  const grown = new Map(seen.map((d) => [d.key, grewOf(d)]));
  const disks = inv.disks.map((d) => {
    if (!d.badSpots) return d;
    const { grew: _, ...counts } = d.badSpots, grew = grown.get(diskKey(inv.disks, d));
    return { ...d, badSpots: grew ? { ...counts, grew } : counts };
  });
  return { inv: { ...inv, disks }, log: next, changed };
}

/** The drive with what its SMART attributes say filled in wherever the helper had no figure of its own. */
export function withSmart(d: Disk): Disk {
  if (!d.smart?.length) return d;
  const f = smartFacts(d), spotsNow = d.badSpots ?? badSpots(d);
  return {
    ...d,
    ...(spotsNow ? { badSpots: spotsNow } : {}),
    ...(d.healthPercent == null && f.lifeLeft != null ? { healthPercent: f.lifeLeft } : {}),
    ...(d.writtenTb == null && f.writtenTb != null ? { writtenTb: f.writtenTb } : {}),
    ...(d.readTb == null && f.readTb != null ? { readTb: f.readTb } : {}),
    ...(d.powerOnHours == null && f.powerOnHours ? { powerOnHours: f.powerOnHours } : {}),
    ...(d.powerCycles == null && f.powerCycles != null ? { powerCycles: f.powerCycles } : {}),
    ...(d.unsafeShutdowns == null && f.unsafeShutdowns != null ? { unsafeShutdowns: f.unsafeShutdowns } : {}),
  };
}

/** The inventory with every drive's SMART facts filled in. Safe to run more than once. */
export function withDriveFacts(inv: Inventory): Inventory {
  return inv.disks.some((d) => d.smart?.length) ? { ...inv, disks: inv.disks.map(withSmart) } : inv;
}

// ----- What each counter means, in a sentence -----

export interface CounterMeaning {
  says: string;
  /** The maker's own name for it, where the number means something else than on most drives. */
  name?: string;
  /** How its raw number is read. used: percent of its life. packed: other figures sit in its upper bytes, so only the lowest four are the count. */
  raw?: "count" | "packed" | "hours" | "sectors" | "mib32" | "used";
}
type Meanings = Record<number, CounterMeaning>;

/** The NVMe health log, the same on every NVMe drive (NVM Express Base Specification 1.4, SMART / Health Information log). */
export const nvmeMeanings: Meanings = {
  0x01: { says: "Any fault the drive reports. 00h is none." },
  0x02: { says: "The drive's own main sensor." },
  0x03: { says: "Flash kept back to replace worn parts." },
  0x04: { says: "Under this, it warns that it may fail." },
  0x05: { says: "How much of its rated writing is done." },
  0x06: { says: "Reading doesn't wear a drive." },
  0x07: { says: "Writing is what wears an SSD." },
  0x08: { says: "Times it was asked for data." },
  0x09: { says: "Times it was given data." },
  0x0a: { says: "Time spent working on them." },
  0x0b: { says: "Times it was switched on." },
  0x0c: { says: "Hours it has been on.", raw: "hours" },
  0x0d: { says: "Off without shutting down first." },
  0x0e: { says: "Data it couldn't read back. Over 0 matters." },
  0x0f: { says: "Most are harmless, like unknown commands." },
  0x10: { name: "Minutes too warm", says: "Past the heat where it starts to slow." },
  0x11: { name: "Minutes critically hot", says: "Past the heat where it slows down hard." },
};

/** The same on SSDs and hard drives, from the ATA drafts every maker follows. */
const anySata: Meanings = {
  9: { says: "Hours it has been on.", raw: "hours" },
  12: { says: "Times it was switched on.", raw: "packed" },
  190: { says: "Its temperature, from a second sensor on many drives." },
  194: { says: "The drive's own main sensor." },
  199: { says: "Data damaged on its way over the cable. If it keeps growing, change the cable.", raw: "packed" },
};

/**
 * Hard drives. Seagate, WD, Toshiba and HGST use these numbers alike: the ones that tell a failing drive are Backblaze's
 * (https://www.backblaze.com/blog/hard-drive-smart-stats/).
 */
const hardDrive: Meanings = {
  1: { says: "How often a read needed another try. Seagate packs two figures in it, so a huge raw number is normal." },
  2: { says: "How fast it works overall, by its own measure." },
  3: { says: "How long the platters take to get up to speed." },
  4: { says: "Times the platters spun up.", raw: "packed" },
  5: { says: "Bad spots swapped for spare ones. A few that stay the same are fine, a growing count isn't.", raw: "packed" },
  7: { says: "How often the heads missed their track. A huge raw number is normal on Seagate." },
  8: { says: "How fast the heads find their track." },
  10: { says: "Times it needed more than one try to spin up. Should stay 0.", raw: "packed" },
  11: { says: "Times it had to line its heads up again.", raw: "packed" },
  22: { says: "Helium left inside. Under its limit, the drive leaks." },
  183: { says: "Times the link to the board dropped to a slower speed.", raw: "packed" },
  184: { says: "Data damaged inside the drive on its way to the cable. Should stay 0.", raw: "packed" },
  187: { says: "Reads it gave up on. Over 0 matters.", raw: "packed" },
  188: { says: "Commands it took too long over, often from a loose cable or weak power." },
  189: { says: "Writes made with the heads too far from the platter.", raw: "packed" },
  191: { says: "Knocks it felt while running.", raw: "packed" },
  192: { says: "Times the heads were parked in a hurry, as when the power went.", raw: "packed" },
  193: { says: "Times the heads were parked. Drives are built for hundreds of thousands.", raw: "packed" },
  195: { says: "Small read errors it fixed itself. Large numbers are normal." },
  196: { says: "Times it tried to move a bad spot.", raw: "packed" },
  197: { says: "Spots it couldn't read and will try again. Over 0 matters.", raw: "packed" },
  198: { says: "Spots its own scan couldn't read. Over 0 matters.", raw: "packed" },
  200: { says: "How often a write went wrong, by its own measure." },
  220: { says: "How far the platters have shifted, usually from a knock." },
  222: { says: "Hours the heads spent over the platters.", raw: "hours" },
  223: { says: "Times the heads needed another try to load.", raw: "packed" },
  240: { says: "Hours the heads spent over the platters.", raw: "hours" },
  241: { says: "Everything written to it.", raw: "sectors" },
  242: { says: "Everything read from it.", raw: "sectors" },
  254: { says: "Times it felt itself falling.", raw: "packed" },
};

/** SSDs by maker, as only the maker says what its numbers are. */
const ssdMeanings: Record<Maker, Meanings> = {
  // Micron's technical note TN-FD-22, for Crucial and Micron.
  crucial: {
    1: { says: "How often a read needed fixing." },
    5: { says: "Flash blocks that wore out and were swapped for spare ones.", raw: "packed" },
    171: { says: "Times writing to the flash failed.", raw: "packed" },
    172: { says: "Times erasing the flash failed.", raw: "packed" },
    173: { says: "How often each block has been erased, on average.", raw: "packed" },
    174: { says: "Off without Windows shutting it down first.", raw: "packed" },
    180: { says: "Spare flash blocks still unused.", raw: "packed" },
    183: { says: "Times the link to the board dropped to a slower speed.", raw: "packed" },
    184: { says: "Data damaged inside the drive. Should stay 0.", raw: "packed" },
    187: { says: "Reads it gave up on. Over 0 matters.", raw: "packed" },
    196: { says: "Times it swapped out a worn block.", raw: "packed" },
    197: { says: "Spots it will check again.", raw: "packed" },
    198: { says: "Spots its own scan couldn't read.", raw: "packed" },
    202: { says: "Its mark counts down from 100 as the flash wears.", raw: "used" },
    206: { says: "How often a write went wrong." },
    210: { says: "Data saved by the drive's own spare copy.", raw: "packed" },
    246: { says: "Everything the PC wrote to it.", raw: "sectors" },
    247: { says: "Flash pages written because the PC asked.", raw: "count" },
    248: { says: "Flash pages the drive wrote to keep itself tidy.", raw: "count" },
  },
  // Samsung's white paper on its SSDs' SMART attributes.
  samsung: {
    5: { says: "Flash blocks that went bad and were swapped for spare ones.", raw: "packed" },
    177: { says: "Its mark counts down from 100 as the flash wears. The value is how often each block was erased.", raw: "packed" },
    179: { says: "Spare blocks already in use.", raw: "packed" },
    181: { says: "Times writing to the flash failed.", raw: "packed" },
    182: { says: "Times erasing the flash failed.", raw: "packed" },
    183: { name: "Blocks that went bad in use", says: "Flash blocks that failed while working.", raw: "packed" },
    187: { says: "Errors it couldn't fix. Over 0 matters.", raw: "packed" },
    195: { says: "How often reads needed fixing. 0 is best." },
    235: { says: "Times it had to tidy up after losing power.", raw: "packed" },
    241: { says: "Everything the PC wrote to it.", raw: "sectors" },
    242: { says: "Everything the PC read from it.", raw: "sectors" },
  },
  // Intel's product specifications for its SATA SSDs.
  intel: {
    5: { says: "Flash blocks that went bad and were swapped for spare ones.", raw: "packed" },
    170: { says: "Spare flash left. It counts down from 100." },
    171: { says: "Times writing to the flash failed.", raw: "packed" },
    172: { says: "Times erasing the flash failed.", raw: "packed" },
    174: { says: "Off without Windows shutting it down first.", raw: "packed" },
    183: { says: "Times the link to the board dropped to a slower speed.", raw: "packed" },
    184: { says: "Data damaged inside the drive. Should stay 0.", raw: "packed" },
    187: { says: "Errors it couldn't fix. Over 0 matters.", raw: "packed" },
    192: { name: "Unexpected power losses", says: "Off without Windows shutting it down first.", raw: "packed" },
    225: { says: "Everything the PC wrote to it.", raw: "mib32" },
    232: { says: "Spare flash left. It counts down from 100." },
    233: { says: "Its mark counts down from 100 as the flash wears." },
    241: { says: "Everything the PC wrote to it.", raw: "mib32" },
    242: { says: "Everything the PC read from it.", raw: "mib32" },
    249: { says: "Everything written to the flash itself, in GB.", raw: "count" },
  },
};

/** What a SATA drive's counter means on this drive. Undefined where the number is the maker's own and Rig has no list of it. */
export function smartMeaning(d: Pick<Disk, "model" | "media">, id: number): CounterMeaning | undefined {
  const maker = makerOf(d.model);
  return (d.media === "hdd" ? hardDrive : d.media === "ssd" && maker ? ssdMeanings[maker] : {})[id]
    ?? (d.media === "ssd" && id === LIFE_ANY_SSD ? { says: "Counts down from 100 on most SSDs." } : anySata[id]);
}

/** A counter's raw number as a figure: without what the maker keeps in its upper bytes, and data as bytes. */
export function smartFigure(raw: number, as: CounterMeaning["raw"]): { n: number; bytes?: true; hours?: true; used?: true } {
  if (as === "sectors") return { n: raw * 512, bytes: true };
  if (as === "mib32") return { n: raw * 32 * 1024 * 1024, bytes: true };
  if (as === "hours") return { n: low32(raw), hours: true };
  if (as === "used") return { n: raw, used: true };
  return { n: as === "packed" ? low32(raw) : raw };
}
