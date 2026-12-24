// Memory timings at another speed: the time the maker tested, in nanoseconds, counted in ticks of the new clock.
import { isTable, type FactTable, type UnitFacts } from "../sheet/model";

/** One row of a stick's own list: a profile (XMP, EXPO) or a standard speed. Waits in clock ticks. */
export interface Timings { name: string; ddr: 4 | 5; mts: number; cl: number; rcd: number; rp: number; ras: number; rc: number; rfc?: number; volts?: number }

/** A tick, in ns. Memory moves data twice in each. */
export const tick = (mts: number) => 2000 / mts;
export const waitNs = (t: Pick<Timings, "cl" | "mts">) => t.cl * tick(t.mts);
export const inWords = (t: Pick<Timings, "cl" | "rcd" | "rp" | "ras">) => `${t.cl}-${t.rcd}-${t.rp}-${t.ras}`;
/** GB/s at most, over a road this many bits wide. */
export const gbps = (mts: number, bits: number) => (mts * bits) / 8000;

const rows = (t: FactTable | undefined): Timings[] => (t?.rows ?? []).flatMap((r): Timings[] => {
  const at = (col: string) => r[t!.cols.indexOf(col)];
  const speed = /^DDR([45])\S*-(\d+)$/.exec(String(at("Speed"))), waits = String(at("CL-tRCD-tRP-tRAS")).split("-").map(Number);
  if (!speed || waits.length !== 4 || waits.some((n) => !(n > 0))) return [];
  const [cl, rcd, rp, ras] = waits, rc = Number(at("tRC")), rfc = Number(at("tRFC")), volts = parseFloat(String(at("Voltage")));
  return [{ name: String(at("Profile")), ddr: speed[1] === "5" ? 5 : 4, mts: Number(speed[2]), cl, rcd, rp, ras, rc: rc > 0 ? rc : ras + rp, ...(rfc > 0 ? { rfc } : {}), ...(volts > 0 ? { volts } : {}) }];
});
const listed = (stick: UnitFacts, id: string) => { const v = stick.facts[id]; return rows(isTable(v) ? v : undefined); };
export const profilesOf = (stick: UnitFacts) => listed(stick, "ram.profiles");
export const standardsOf = (stick: UnitFacts) => listed(stick, "ram.jedec");
