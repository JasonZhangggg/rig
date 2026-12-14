// What a SATA drive's own SMART attributes say, in plain facts with units. The helper sends the attributes raw
// (Disk.smart); what each one means depends on the drive's maker, so only meanings Rig knows for sure are read, and an
// attribute that means different things on different drives is left out rather than guessed.

import type { Disk, Inventory, SmartAttribute } from "./telemetry";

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

/** The drive with what its SMART attributes say filled in wherever the helper had no figure of its own. */
export function withSmart(d: Disk): Disk {
  if (!d.smart?.length) return d;
  const f = smartFacts(d);
  return {
    ...d,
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
