// The processor's published figures, by the name and the numbers it gives itself (partData.ts), and what Intel publishes
// about its steppings and microcode (data/cpuSteppings.json).

import steppingsJson from "../../data/cpuSteppings.json";
import { cpuOf, type CpuPart, type FigureSpan } from "../../partData";
import type { FactValue, NoValue, UnitFacts } from "../model";
import type { Derive } from "../derive";

type Stepping = [name: string | null, microcode: number | null, published: string | null];
const STEPPINGS = steppingsJson.steppings as unknown as Record<string, Stepping>;

const text = (u: UnitFacts, id: string) => { const v = u.facts[id]; return typeof v === "string" ? v : undefined; };
const hex = (u: UnitFacts, id: string) => { const n = parseInt(text(u, id) ?? "", 16); return Number.isNaN(n) ? undefined : n; };
/** Family, model and stepping, as the helper writes them: in hex, with the extended ones already added in. */
const ids = (u: UnitFacts) => ({ family: hex(u, "cpu.extFamily"), model: hex(u, "cpu.extModel"), stepping: hex(u, "cpu.stepping") });
const part = (u: UnitFacts) => cpuOf({ name: text(u, "cpu.brand") ?? u.name, ...ids(u) });
const from = (pick: (p: CpuPart) => FactValue | undefined) => (u: UnitFacts) => { const p = part(u); return p && pick(p); };

const span = (v: FigureSpan | undefined, unit: string) => (Array.isArray(v) ? `${v[0]} to ${v[1]} ${unit}` : v);
const transistors = (m: number) => (m >= 1000 ? `${Number((m / 1000).toFixed(2))} billion` : `${m} million`);

const two = (n: number) => n.toString(16).padStart(2, "0");
const stepping = (u: UnitFacts): Stepping | undefined => {
  const { family, model, stepping: s } = ids(u);
  return text(u, "cpu.vendor") === "GenuineIntel" && family !== undefined && model !== undefined && s !== undefined ? STEPPINGS[`${two(family)}-${two(model)}-${two(s)}`] : undefined;
};

/**
 * AMD names a stepping by its model's last digit and its stepping: 00A20F12h is B2, as its revision guides list them
 * (56323's Rome-B0, 56683's Milan-B1 and B2, 58251's Turin-C1). Models past that pattern get no name.
 */
function amdRevision(u: UnitFacts): string | undefined {
  const { family, model, stepping: s } = ids(u);
  if (text(u, "cpu.vendor") !== "AuthenticAMD" || family === undefined || family < 0x17 || model === undefined || s === undefined || (model & 15) > 2) return undefined;
  return `${"ABC"[model & 15]}${s}`;
}

/**
 * Intel's Vmin Shift fix. Intel asks for microcode 0x12F or later (support article 000102331), which is numbered for one
 * design of the 13th and 14th Gen desktop chips: signature B0671h.
 */
function vminFix(u: UnitFacts): FactValue | NoValue {
  const name = text(u, "cpu.brand") ?? u.name, gen = /\bi[579]-1[34]\d{3}(K|KF|KS|F|T)?\b/i.test(name);
  if (!gen || hex(u, "cpu.signature") !== 0xb0671) return { why: "unsupported", say: gen ? "Intel's fix is for another design of this generation" : "Not needed: only some 13th and 14th Gen desktop processors" };
  const now = parseInt(text(u, "cpu.microcode") ?? "", 16);
  if (Number.isNaN(now)) return { why: "failed", say: "Windows didn't give the microcode, so Rig can't tell" };
  return now >= 0x12f ? "In: this PC runs 0x12F or later" : "Missing: update the BIOS to one with microcode 0x12F or later";
}

export const cpuDerived: Derive = {
  "cpu.codeName": from((p) => p.codeName),
  "cpu.socket": from((p) => p.socket),
  "cpu.process": from((p) => p.process ?? (p.processNm ? `${p.processNm} nm` : undefined)),
  "cpu.tdp": from((p) => span(p.tdpW, "W")),
  "cpu.maxTurboPower": (u) => part(u)?.maxTurboW ?? (part(u)?.maker === "amd" ? { why: "nofigure", say: "AMD gives none" } : undefined),
  "cpu.released": from((p) => p.released),
  "cpu.memory": from((p) => p.memory),
  "cpu.pcie": from((p) => (p.pcieGen ? `PCIe ${p.pcieGen}.0${p.pcieLanes ? `, ${p.pcieLanes} lanes` : ""}` : undefined)),
  "cpu.baseMhz": from((p) => p.baseMhz),
  "cpu.boostMhz": from((p) => p.boostMhz),
  "cpu.dieSize": from((p) => (p.dieMm2 ? `${p.dieMm2} mm²` : p.dies?.map((d) => `${d.part} ${d.mm2} mm²`).join(", "))),
  "cpu.transistors": from((p) => (p.transistorsM ? transistors(p.transistorsM) : p.dies?.filter((d) => d.transistorsM).map((d) => `${d.part} ${transistors(d.transistorsM!)}`).join(", ") || undefined)),
  "cpu.bus": (u) => {
    const vendor = text(u, "cpu.vendor"), { family } = ids(u);
    return vendor === "GenuineIntel" ? "DMI" : vendor === "AuthenticAMD" && family !== undefined && family >= 0x17 ? "PCI Express, with Infinity Fabric inside" : undefined;
  },
  "cpu.revision": (u) => stepping(u)?.[0] ?? amdRevision(u),
  "cpu.microcodeNewest": (u) => {
    const s = stepping(u);
    if (s?.[1]) return `0x${s[1].toString(16).toUpperCase()}`;
    return text(u, "cpu.vendor") === "AuthenticAMD" ? { why: "nofigure", say: "AMD doesn't publish a list" } : undefined;
  },
  "cpu.vminFix": vminFix,
};
