// Processors as the helper answers for them. Limits and microcode are invented; the rest follows the models' own documents.
import type { UnitFacts } from "../../../src";
import { cpuShape } from "../../../src/demo/units/cpuShape";
import { demoUnit } from "../../../src/demo/units/fill";

const table = (cols: string[], ...rows: (string | number | null)[][]) => ({ cols, rows });

/** Jason's: a Core i7-9700, with admin rights and the sensor driver in. */
export const i79700: UnitFacts = demoUnit("cpu", "cpu", "Intel Core i7-9700", {
  name: "Intel Core i7-9700", brand: "Intel(R) Core(TM) i7-9700 CPU @ 3.00GHz", vendor: "GenuineIntel", socket: "LGA1151", cores: 8, threads: 8, coreKinds: "All the same", smt: "This model doesn't have it",
  baseMhz: 3000, boostMhz: 4700, busMhz: 100, multiplier: "8x to 47x", unlocked: "Multiplier locked", boostState: "On", speedShift: "Yes, with Speed Shift", turboRatios: "47x with 1 core, 46x with 2, 45x with 3 to 4, 43x with 5 to 8", bestCores: "None stands out: all are rated the same",
  pl1: 65, pl2: 130, tau: "28 s", powerLock: false, tdp: 65, tjmax: 100, tjOffset: "None", // invented settings
  l1d: "8 × 32 KB, 8-way, 64-byte line", l1i: "8 × 32 KB, 8-way, 64-byte line", l2: "8 × 256 KB, 4-way, 64-byte line", l3: "12 MB, 12-way, 64-byte line", l3Shared: "All 8 cores", ccds: "One, with 8 cores", numa: 1, packages: 1,
  kinds: table(["Kind", "Cores", "Threads", "Base MHz", "Boost MHz", "L1 data", "L1 instruction", "L2"], ["Core", 8, 8, 3000, 4700, "32 KB", "32 KB", "256 KB"]),
  ...cpuShape([{ kind: "Core", cores: 8, l1d: [32, 8], l1i: [32, 8], l2: [256, 4], l3: { group: 0, size: [12288, 12] }, rank: Array(8).fill(1) }]),
  instructions: "MMX SSE SSE2 SSE3 SSSE3 SSE4.1 SSE4.2 x86-64 AES-NI AVX AVX2 FMA3".split(" "), level: "x86-64-v3", avx512: "No", apx: false, virtualization: "On (Intel VT-x)", sgx: "None that programs can use", shadowStack: false,
  family: "6", extFamily: "6", model: "E", extModel: "9E", stepping: "D", signature: "000906ED", maxLeaf: "16h / 80000008h", address: "39-bit real, 48-bit in a program", sample: "Production",
  microcode: "0xFC", microcodeBios: "0xF8", // invented
}, [
  [{ why: "unsupported", say: "The sensor driver doesn't let this one be read yet" }, "pl4 ringRatio"],
  [{ why: "unsupported", say: "Only on AMD processors" }, "ppt tdc edc pstates smu pbo"],
]);

/** A Ryzen 5 5600X on a PC where Rig has no admin rights. */
export const r5600x: UnitFacts = demoUnit("cpu", "cpu", "AMD Ryzen 5 5600X", {
  name: "AMD Ryzen 5 5600X", brand: "AMD Ryzen 5 5600X 6-Core Processor", vendor: "AuthenticAMD", socket: "AM4", cores: 6, threads: 12, coreKinds: "All the same", smt: "On, two threads a core", l3: "32 MB, 16-way, 64-byte line",
  family: "F", extFamily: "19", model: "1", extModel: "21", stepping: "2", signature: "00A20F12", microcode: "0xA201211",
}, [
  [{ why: "admin" }, "pstates boostState"],
  [{ why: "unsupported", say: "AMD doesn't publish where its processors keep this. Ryzen Master shows it" }, "ppt tdc edc"],
]);

/** An i9-14900K with a BIOS from before Intel's fix. */
export const i914900k = (microcode: string): UnitFacts => demoUnit("cpu", "cpu", "Intel Core i9-14900K", {
  name: "Intel Core i9-14900K", brand: "Intel(R) Core(TM) i9-14900K", vendor: "GenuineIntel", cores: 24, threads: 32, coreKinds: "8 P-cores + 16 E-cores",
  family: "6", extFamily: "6", model: "7", extModel: "B7", stepping: "1", signature: "000B0671", microcode,
});

const KINDS = ["Kind", "Cores", "Threads", "Base MHz", "Boost MHz", "L1 data", "L1 instruction", "L2"];

/** An i7-13700K: 8 P-cores with two threads each, and 8 E-cores that share an L2 by fours. */
export const i713700k: UnitFacts = demoUnit("cpu", "cpu", "Intel Core i7-13700K", {
  name: "Intel Core i7-13700K", brand: "13th Gen Intel(R) Core(TM) i7-13700K", vendor: "GenuineIntel", socket: "LGA1700", cores: 16, threads: 24, coreKinds: "8 P-cores + 8 E-cores", smt: "On, for the P-cores",
  baseMhz: 3400, boostMhz: 5400, busMhz: 100, multiplier: "8x to 54x", unlocked: "Multiplier unlocked", boostState: "On", pl1: 125, pl2: 253, tau: "56 s", powerLock: false, tdp: 125, tjmax: 100, tjOffset: "None",
  kinds: table(KINDS, ["P-core", 8, 16, 3400, 5400, "48 KB", "32 KB", "2 MB"], ["E-core", 8, 8, 2500, 4200, "32 KB", "64 KB", "4 MB"]),
  ...cpuShape([
    { kind: "P-core", cores: 8, smt: 2, l1d: [48, 12], l1i: [32, 8], l2: [2048, 16], l3: { group: 0, size: [30720, 12] } },
    { kind: "E-core", cores: 8, l1d: [32, 8], l1i: [64, 8], l2: [4096, 16], share: 4, l3: { group: 0, size: [30720, 12] } },
  ]),
  instructions: "SSE4.2 x86-64 AES-NI SHA AVX AVX2 FMA3 AVX-VNNI".split(" "), level: "x86-64-v3", avx512: "No", virtualization: "On (Intel VT-x)",
  family: "6", extFamily: "6", model: "7", extModel: "B7", stepping: "1", signature: "000B0671", microcode: "0x12F",
});

/** A Ryzen 9 7950X3D: two groups of 8 cores, one with V-Cache on it. */
export const r7950x3d: UnitFacts = demoUnit("cpu", "cpu", "AMD Ryzen 9 7950X3D", {
  name: "AMD Ryzen 9 7950X3D", brand: "AMD Ryzen 9 7950X3D 16-Core Processor", vendor: "AuthenticAMD", socket: "AM5", cores: 16, threads: 32, coreKinds: "All the same", smt: "On, two threads a core", ccds: "2, with 8 cores each",
  kinds: table(KINDS, ["Core", 16, 32, null, null, "32 KB", "32 KB", "1 MB"]),
  ...cpuShape([0, 1].map((group) => ({ kind: "Core", cores: 8, smt: 2, l1d: [32, 8], l1i: [32, 8], l2: [1024, 8], l3: { group, size: [group ? 32768 : 98304, 16] } }))),
  family: "F", extFamily: "19", model: "1", extModel: "61", stepping: "2", signature: "00A60F12",
});
