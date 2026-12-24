// The demo PCs' processors, as the helper would read them. The names, counts and caches are the real models'; limits,
// microcode and what the BIOS has on are made up to fit each PC's story.
import type { FactTable, FactValue, UnitFacts } from "../../sheet/model";
import { cpuShape } from "./cpuShape";
import { demoUnit, type DemoPc, type Without } from "./fill";

const FEATURES: [group: string, name: string, what: string][] = [
  ["Vector maths", "SSE4.2", "Text compare and CRC32"], ["Vector maths", "AVX", "256-bit floating point"], ["Vector maths", "AVX2", "256-bit integers"], ["Vector maths", "FMA3", "Multiply and add in one step"],
  ["Vector maths", "AVX-512F", "512-bit foundation"], ["Vector maths", "SSE4a", "AMD's own SSE additions"], ["Vector maths", "AVX10", "AVX-512's instructions on one common footing"], ["Vector maths", "APX", "Twice the general registers"],
  ["AI and matrix", "AVX-512 VNNI", "8-bit AI maths on 512 bits"], ["AI and matrix", "AVX-VNNI", "8-bit AI maths on 256 bits"], ["AI and matrix", "AMX-TILE", "Matrix registers"],
  ["Bits and memory", "x86-64", "64-bit programs"], ["Bits and memory", "POPCNT", "Counts set bits"], ["Bits and memory", "BMI2", "More bit handling"], ["Bits and memory", "TSX", "Transactional memory"],
  ["Encryption", "AES-NI", "AES encryption, which BitLocker uses"], ["Encryption", "SHA", "SHA-1 and SHA-256"], ["Encryption", "VAES", "AES on wide vectors"],
  ["Virtual machines", "VT-x", "Runs virtual machines. Windows' own hypervisor hides it while it runs"], ["Virtual machines", "AMD-V (SVM)", "Runs virtual machines"],
  ["Security", "NX", "Marks memory as data only, which Windows needs"], ["Security", "SMEP", "The system can't run programs' memory"], ["Security", "SGX", "Locked boxes for secrets, gone from newer Core chips"], ["Security", "CET shadow stack", "Guards return addresses, for Windows' stack protection"],
  ["Power and clocks", "Turbo Boost", "Clocks above the base speed when there's room"], ["Power and clocks", "Core Performance Boost", "Clocks above the base speed when there's room"], ["Power and clocks", "Speed Shift (HWP)", "The chip picks its own clocks, faster than Windows can"], ["Power and clocks", "CPPC", "The chip picks its own clocks, faster than Windows can"],
];
const always = ["SSE4.2", "AVX", "AVX2", "FMA3", "x86-64", "POPCNT", "BMI2", "AES-NI", "NX", "SMEP"];
/** Every feature above, with the usual ones and these there. A processor doesn't list its rival's own. */
const features = (amd: boolean, ...here: string[]): FactTable => ({
  cols: ["Group", "Feature", "Here", "What it's for"],
  rows: FEATURES.filter(([, n]) => !(amd ? ["VT-x", "Turbo Boost", "Speed Shift (HWP)"] : ["AMD-V (SVM)", "SSE4a", "Core Performance Boost", "CPPC"]).includes(n)).map(([g, n, w]) => [g, n, always.includes(n) || here.includes(n) ? "Yes" : "No", w]),
});
const table = (cols: string, ...rows: FactTable["rows"]): FactTable => ({ cols: cols.split("|"), rows });
const KIND = "Kind|Cores|Threads|Base MHz|Boost MHz|L1 data|L1 instruction|L2";
const GUARDS = "Flaw|Here|About";
/** Zen 4 cores, eight to an L3. */
const zen4 = (l3Mb: number, rank: number[]) => cpuShape([{ kind: "Core", cores: 8, smt: 2, l1d: [32, 8], l1i: [32, 8], l2: [1024, 8], l3: { group: 0, size: [l3Mb * 1024, 16] }, rank }]);

const INTEL = "MMX SSE SSE2 SSE3 SSSE3 SSE4.1 SSE4.2 x86-64 AES-NI".split(" ");
const AMD = "MMX SSE SSE2 SSE3 SSSE3 SSE4.1 SSE4.2 SSE4a x86-64 AES-NI SHA AVX AVX2 FMA3 AVX-512".split(" ");

const desktop: Record<string, FactValue> = { packages: 1, numa: 1, l3Shared: "All 8 cores", busMhz: 100, sample: "Production", apx: false };
const common: Without[] = [
  [{ why: "unsupported", say: "This processor has none" }, "l4"],
  [{ why: "unsupported", say: "The board doesn't pass it on. It's printed on the processor" }, "partNumber"],
  [{ why: "unsupported", say: "Processors keep it to themselves. It's printed on the chip" }, "serial"],
  [{ why: "unsupported", say: "This processor has none, or its driver isn't in" }, "npu"],
];
const onAmd: Without[] = [...common,
  [{ why: "unsupported", say: "Intel's own limit: AMD has PPT, TDC and EDC" }, "pl1 pl2 tau powerLock pl4 turboRatios ringRatio"],
  [{ why: "unsupported", say: "This processor has no E-cores" }, "eTurbo"],
  [{ why: "unsupported", say: "AMD doesn't publish where its processors keep this. Ryzen Master shows it" }, "ppt tdc edc"],
  [{ why: "unsupported", say: "It only answers commands sent to the chip's controller, and Rig sends none. Ryzen Master shows it" }, "smu pbo"],
  [{ why: "unsupported", say: "AMD's boost isn't a fixed multiple" }, "multiplier"],
  [{ why: "unsupported", say: "AMD's processors don't say. Most desktop Ryzens are unlocked" }, "unlocked"],
  [{ why: "unsupported", say: "AMD's processors don't say. It's on the model's page on AMD's site" }, "tjmax tjOffset"],
  [{ why: "unsupported" }, "tdp"],
];
const onIntel: Without[] = [...common,
  [{ why: "unsupported", say: "Only on AMD processors" }, "ppt tdc edc pstates smu pbo"],
  [{ why: "unsupported", say: "The sensor driver doesn't let this one be read yet" }, "pl4 ringRatio"],
  [{ why: "unsupported", say: "This processor has no E-cores" }, "eTurbo"],
];
const amdGuards = table(GUARDS, ["Spectre variant 2", "Guarded by the processor (enhanced IBRS)", "Guessed jumps"], ["Meltdown", "Not affected", "Programs reading Windows' own memory"], ["Speculative store bypass", "Ready for programs that ask for it", "Reading a value before it's overwritten"], ["Data sampling (MDS)", "Not affected", "Leftovers in the chip's buffers"], ["Retbleed", "Not affected", "Guessed returns"], ["Inception (SRSO)", "Guarded", "Guessed returns on Zen 3 and Zen 4"]);

const units: Record<DemoPc, () => UnitFacts> = {
  atlas: () => demoUnit("cpu", "cpu", "AMD Ryzen 7 7800X3D", {
    ...desktop, name: "AMD Ryzen 7 7800X3D", brand: "AMD Ryzen 7 7800X3D 8-Core Processor", vendor: "AuthenticAMD", socket: "AM5", cores: 8, threads: 16, coreKinds: "All the same", smt: "On, two threads a core",
    baseMhz: 4200, boostState: "On", speedShift: "Yes, with CPPC", bestCores: "Core 2, then core 5, then core 1, then core 7", ccds: "One, with 8 cores",
    kinds: table(KIND, ["Core", 8, 16, null, null, "32 KB", "32 KB", "1 MB"]), ...zen4(96, [2, 1, 4, 3, 1, 4, 2, 3]),
    pstates: table("State|MHz|Volts", ["P0", 4200, null], ["P1", 3000, null], ["P2", 1700, null]),
    l1d: "8 × 32 KB, 8-way, 64-byte line", l1i: "8 × 32 KB, 8-way, 64-byte line", l2: "8 × 1 MB, 8-way, 64-byte line", l3: "96 MB, 16-way, 64-byte line",
    instructions: AMD, level: "x86-64-v4", avx512: "AVX-512 F, DQ, CD, BW, VL, IFMA, VBMI, VBMI2, BITALG, VPOPCNTDQ, VNNI, BF16", virtualization: "On (AMD-V)", features: features(true, "AVX-512F", "SSE4a", "AVX-512 VNNI", "SHA", "VAES", "AMD-V (SVM)", "CET shadow stack", "Core Performance Boost", "CPPC"),
    family: "F", extFamily: "19", model: "1", extModel: "61", stepping: "2", signature: "00A60F12", microcode: "0xA60120C", microcodeBios: "0xA60120C", maxLeaf: "10h / 80000028h", address: "48-bit real, 48-bit in a program",
    tlb: table("TLB|Pages|Entries|Ways", ["Instruction", "4 KB", 64, "full"], ["Data", "4 KB", 72, "full"], ["Second level, instruction", "4 KB", 512, "4-way"], ["Second level, data", "4 KB", 3072, "12-way"]), mitigations: amdGuards, sgx: "None that programs can use", shadowStack: true,
  }, onAmd),

  comet: () => demoUnit("cpu", "cpu", "AMD Ryzen 9 8945HS w/ Radeon 780M Graphics", {
    ...desktop, name: "AMD Ryzen 9 8945HS w/ Radeon 780M Graphics", brand: "AMD Ryzen 9 8945HS w/ Radeon 780M Graphics", vendor: "AuthenticAMD", socket: "FP8", cores: 8, threads: 16, coreKinds: "All the same", smt: "On, two threads a core",
    baseMhz: 4000, boostState: "On", speedShift: "Yes, with CPPC", bestCores: "Core 1, then core 4, then core 3, then core 8", ccds: "One, with 8 cores",
    kinds: table(KIND, ["Core", 8, 16, null, null, "32 KB", "32 KB", "1 MB"]), ...zen4(16, [1, 4, 2, 1, 4, 3, 3, 2]),
    pstates: table("State|MHz|Volts", ["P0", 4000, null], ["P1", 2400, null], ["P2", 1600, null]),
    l1d: "8 × 32 KB, 8-way, 64-byte line", l1i: "8 × 32 KB, 8-way, 64-byte line", l2: "8 × 1 MB, 8-way, 64-byte line", l3: "16 MB, 16-way, 64-byte line",
    instructions: AMD, level: "x86-64-v4", avx512: "AVX-512 F, DQ, CD, BW, VL, IFMA, VBMI, VBMI2, BITALG, VPOPCNTDQ, VNNI, BF16", virtualization: "On (AMD-V)", npu: "NPU Compute Accelerator Device", features: features(true, "AVX-512F", "SSE4a", "AVX-512 VNNI", "SHA", "VAES", "AMD-V (SVM)", "CET shadow stack", "Core Performance Boost", "CPPC"),
    family: "F", extFamily: "19", model: "5", extModel: "75", stepping: "2", signature: "00A70F52", microcode: "0xA705208", microcodeBios: "0xA705206", maxLeaf: "10h / 80000028h", address: "48-bit real, 48-bit in a program",
    tlb: table("TLB|Pages|Entries|Ways", ["Instruction", "4 KB", 64, "full"], ["Data", "4 KB", 72, "full"], ["Second level, instruction", "4 KB", 512, "4-way"], ["Second level, data", "4 KB", 3072, "12-way"]), mitigations: amdGuards, sgx: "None that programs can use", shadowStack: true,
  }, onAmd),

  pebble: () => demoUnit("cpu", "cpu", "Intel Core Ultra 7 155H", {
    ...desktop, l3Shared: "14 cores; 2 have none", name: "Intel Core Ultra 7 155H", brand: "Intel(R) Core(TM) Ultra 7 155H", vendor: "GenuineIntel", socket: "BGA2049", cores: 16, threads: 22, coreKinds: "6 P-cores + 8 E-cores + 2 LP E-cores", smt: "On, for the P-cores",
    baseMhz: 1400, boostMhz: 4800, multiplier: "4x to 48x", unlocked: "Multiplier locked", boostState: "On", speedShift: "Yes, with Speed Shift", bestCores: "P-core 2, then P-core 3, then P-core 1, then P-core 4", ccds: "One, with 14 cores",
    pl1: 28, pl2: 64, tau: "28 s", powerLock: true, tdp: 28, tjmax: 110, tjOffset: "10°C: it slows down at 100°C",
    kinds: table(KIND, ["P-core", 6, 12, 1400, 4800, "48 KB", "64 KB", "2 MB"], ["E-core", 8, 8, 900, 3800, "32 KB", "64 KB", "2 MB"], ["LP E-core", 2, 2, 700, 2500, "32 KB", "64 KB", "2 MB"]),
    ...cpuShape([
      { kind: "P-core", cores: 6, smt: 2, l1d: [48, 12], l1i: [64, 8], l2: [2048, 16], l3: { group: 0, size: [24576, 12] }, rank: [2, 1, 1, 2, 2, 2] },
      { kind: "E-core", cores: 8, l1d: [32, 8], l1i: [64, 8], l2: [2048, 16], share: 4, l3: { group: 0, size: [24576, 12] }, rank: Array(8).fill(3) },
      { kind: "LP E-core", cores: 2, l1d: [32, 8], l1i: [64, 8], l2: [2048, 16], share: 2, rank: [4, 4] },
    ]),
    l1d: "6 × 48 KB, 12-way, 64-byte line; 10 × 32 KB, 8-way, 64-byte line", l1i: "16 × 64 KB, 8-way, 64-byte line", l2: "9 × 2 MB, 16-way, 64-byte line", l3: "24 MB, 12-way, 64-byte line",
    instructions: [...INTEL, "SHA", "AVX", "AVX2", "FMA3", "AVX-VNNI"], level: "x86-64-v3", avx512: "No", virtualization: "On (Intel VT-x)", npu: "Intel(R) AI Boost", features: features(false, "AVX-VNNI", "SHA", "VAES", "VT-x", "CET shadow stack", "Turbo Boost", "Speed Shift (HWP)"),
    family: "6", extFamily: "6", model: "A", extModel: "AA", stepping: "4", signature: "000A06A4", microcode: "0x25", microcodeBios: "0x1F", maxLeaf: "23h / 80000008h", address: "46-bit real, 48-bit in a program",
    tlb: table("TLB|Pages|Entries|Ways", ["Instruction", "4 KB", 256, "8-way"], ["Data loads", "4 KB", 96, "full"], ["Second level", "4 KB / 2 MB", 2048, "16-way"]),
    mitigations: table(GUARDS, ["Spectre variant 2", "Guarded by the processor (enhanced IBRS)", "Guessed jumps"], ["Meltdown", "Not affected", "Programs reading Windows' own memory"], ["Data sampling (MDS)", "Not affected", "Leftovers in the chip's buffers"], ["Branch history injection", "Guarded", "Steering guessed jumps from outside"], ["Downfall (GDS)", "Not affected", "Gathering from memory in AVX"], ["Register file sampling (RFDS)", "Not affected", "Leftovers on Atom-type cores"]),
    sgx: "None that programs can use", shadowStack: true,
  }, [...onIntel, [{ why: "unsupported", say: "The sensor driver doesn't let this one be read yet" }, "eTurbo"], [{ why: "unsupported", say: "On processors with two kinds of core, Rig doesn't read this yet" }, "turboRatios"]]),

  forge: () => demoUnit("cpu", "cpu", "Intel Core i7-8700K", {
    ...desktop, l3Shared: "All 6 cores", name: "Intel Core i7-8700K", brand: "Intel(R) Core(TM) i7-8700K CPU @ 3.70GHz", vendor: "GenuineIntel", socket: "LGA1151", cores: 6, threads: 12, coreKinds: "All the same", smt: "On, two threads a core",
    baseMhz: 3700, boostMhz: 4700, multiplier: "8x to 47x", unlocked: "Multiplier unlocked", boostState: "On", speedShift: "Yes, with Speed Shift", turboRatios: "47x with 1 core, 46x with 2, 44x with 3 to 4, 43x with 5 to 6", bestCores: "None stands out: all are rated the same", ccds: "One, with 6 cores",
    pl1: "No limit (the setting is at its highest)", pl2: "No limit (the setting is at its highest)", tau: "28 s", powerLock: false, tdp: 95, tjmax: 100, tjOffset: "None",
    kinds: table(KIND, ["Core", 6, 12, 3700, 4700, "32 KB", "32 KB", "256 KB"]), ...cpuShape([{ kind: "Core", cores: 6, smt: 2, l1d: [32, 8], l1i: [32, 8], l2: [256, 4], l3: { group: 0, size: [12288, 16] }, rank: Array(6).fill(1) }]),
    l1d: "6 × 32 KB, 8-way, 64-byte line", l1i: "6 × 32 KB, 8-way, 64-byte line", l2: "6 × 256 KB, 4-way, 64-byte line", l3: "12 MB, 16-way, 64-byte line",
    instructions: [...INTEL, "AVX", "AVX2", "FMA3"], level: "x86-64-v3", avx512: "No", virtualization: "Off in the BIOS (Intel VT-x)", features: features(false, "TSX", "VT-x", "SGX", "Turbo Boost", "Speed Shift (HWP)"),
    family: "6", extFamily: "6", model: "E", extModel: "9E", stepping: "A", signature: "000906EA", microcode: "0xF8", microcodeBios: "0xF4", maxLeaf: "16h / 80000008h", address: "39-bit real, 48-bit in a program",
    tlb: table("TLB|Pages|Entries|Ways", ["Instruction", "4 KB", 64, "8-way"], ["Data", "4 KB", 64, "4-way"], ["Second level", "4 KB / 2 MB", 1536, "6-way"]),
    mitigations: table(GUARDS, ["Spectre variant 2", "Guarded, with retpoline", "Guessed jumps"], ["Meltdown", "Guarded", "Programs reading Windows' own memory"], ["Speculative store bypass", "Ready for programs that ask for it", "Reading a value before it's overwritten"], ["Data sampling (MDS)", "Guarded", "Leftovers in the chip's buffers"], ["Stale data in I/O (MMIO)", "Guarded", "Leftovers from devices' memory"], ["Downfall (GDS)", "Guarded", "Gathering from memory in AVX"]),
    sgx: "SGX is on", shadowStack: false,
  }, onIntel),
};

export const cpuUnits = (pc: DemoPc): UnitFacts[] => [units[pc]()];
