// Whole PCs for the tuning advice, from the units the other tests use. Kits, BIOS versions and settings are invented.
import type { AdviceInput, FactTable, UnitFacts } from "../../src";
import { demoUnit } from "../../src/demo/units/fill";
import { demoUnits } from "../../src/demo/units";
import { i79700, i914900k } from "./units/cpu";
import { rtx3070 } from "./units/gpu";
import { z370 } from "./units/motherboard";
import { jasonRam } from "./units/ram";
import { windows11 } from "./units/windows";

export const NOW = Date.parse("2026-12-24T12:00:00Z");
export const input = (units: UnitFacts[], more: Partial<AdviceInput> = {}, kind: "tower" | "laptop" = "tower"): AdviceInput => ({ pc: { kind, units }, now: NOW, ...more });
export const withFacts = (u: UnitFacts, facts: UnitFacts["facts"]): UnitFacts => ({ ...u, facts: { ...u.facts, ...facts } });
/** The PC with some facts of a part changed. The memory's are the whole memory's, not a stick's. */
export const changed = (units: UnitFacts[], part: UnitFacts["part"], facts: UnitFacts["facts"]) => units.map((u) => (u.part === part && u.kind !== "stick" ? withFacts(u, facts) : u));

const COLS = ["Profile", "Speed", "CL-tRCD-tRP-tRAS", "tRC", "tRFC", "Voltage", "Real wait"];
export type Row = [name: string, speed: string, waits: string, rc: number, rfc: number, volts: number];
const table = (rows: Row[]): FactTable => ({ cols: COLS, rows: rows.map(([n, s, w, rc, rfc, v]) => [n, s, w, rc, rfc, `${v.toFixed(2)} V`, "10 ns"]) });
const PLAIN4: Row = ["Standard", "DDR4-2133", "15-15-15-36", 50, 374, 1.2], PLAIN5: Row = ["Standard", "DDR5-4800", "40-40-40-77", 117, 708, 1.1];

/** A memory kit: its profile, how many sticks, and whether the profile is on. */
export function kit(o: { row: Row; sticks?: number; on?: boolean; cas?: number[]; alike?: boolean; others?: Row; facts?: UnitFacts["facts"] }): UnitFacts[] {
  const five = o.row[1].startsWith("DDR5"), n = o.sticks ?? 2, plain = five ? PLAIN5 : PLAIN4, on = o.on ?? true, now = on ? o.row : plain, speed = (r: Row) => Number(r[1].split("-")[1]);
  const stick = (i: number): UnitFacts => ({
    part: "ram", id: `stick ${i}`, name: "Kit", kind: "stick",
    facts: {
      "ram.profiles": table([o.others && i >= n / 2 ? o.others : o.row]), "ram.jedec": table([plain]), "ram.cas": (o.cas ?? Array.from({ length: 40 }, (_, k) => k + 9)).map(String), "ram.ranks": 1, "ram.die": five ? "16 Gbit" : "8 Gbit",
      "ram.times": { cols: ["Time", "Nanoseconds"], rows: [["Refresh (tRFC1)", five ? 295 : 350]] },
    },
  });
  return [{
    part: "ram", id: "all", name: "Memory", main: true, kind: "all",
    facts: {
      "ram.type": five ? "DDR5" : "DDR4", "ram.channels": five ? "Dual channel (4 × 32-bit)" : "Dual channel (2 × 64-bit)", "ram.speed": speed(now), "ram.timings": now[2], "ram.voltage": now[5], "ram.fast": on, "ram.alike": o.alike ?? true, ...o.facts,
    },
  }, ...Array.from({ length: n }, (_, i) => stick(i))];
}
export const board = (maker: string, model: string, chipset: string, facts: Record<string, string> = {}): UnitFacts => withFacts(demoUnit("motherboard", "board", model, { maker, model, biosVersion: "1.00", biosDate: "2026-02-01", ...facts }), { "motherboard.chipset": chipset });
export const cpu = (name: string, facts: Record<string, string | number> = {}): UnitFacts => demoUnit("cpu", "cpu", name, { brand: name, vendor: /AMD|Ryzen/.test(name) ? "AuthenticAMD" : "GenuineIntel", ...facts });
export const without = (units: UnitFacts[], part: UnitFacts["part"]) => units.filter((u) => u.part !== part);

/** The owner's: i7-9700 on MSI's Z370-A PRO, a 2 x 8 GB 3000 CL15 kit with XMP on, an RTX 3070. */
export const owner: UnitFacts[] = [i79700, z370, ...jasonRam, rtx3070, windows11];

const EXPO: Row = ["EXPO 1", "DDR5-6000", "30-38-38-96", 134, 884, 1.35];
/** A Ryzen 7 7800X3D on MSI's B650 with a DDR5-6000 kit, EXPO off. */
export const x3dExpoOff: UnitFacts[] = [...["cpu", "motherboard", "windows"].flatMap((p) => demoUnits("atlas").filter((u) => u.part === p)), ...kit({ row: EXPO, on: false })];
export const expo = EXPO;

/** A 14900K on ASUS's Z790 with a BIOS from before Intel's fix, and DDR5-6400 on. */
export const oldRaptor: UnitFacts[] = [
  withFacts(i914900k("0x123"), { "cpu.unlocked": "Multiplier unlocked", "cpu.pl1": 253, "cpu.pl2": 253 }), board("ASUSTeK COMPUTER INC.", "ROG STRIX Z790-E GAMING WIFI", "Intel Z790"),
  ...kit({ row: ["XMP 1", "DDR5-6400", "32-39-39-102", 141, 943, 1.4] }),
];
