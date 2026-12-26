// What a chipset lets you change, and what each board maker calls the settings. Every row was read on its maker's page on
// 24 December 2026; `url` says which.
import type { Facts } from "./facts";
import type { Basis } from "./model";

interface Chipset { /** The processor's own clock. */ cpu: boolean; /** Memory past the processor's promised speed. */ memory: boolean; url: string }
const intel = (id: number, name: string) => `https://www.intel.com/content/www/us/en/products/sku/${id}/intel-${name.toLowerCase()}-chipset/specifications.html`;
const AM4 = "https://www.amd.com/en/products/processors/chipsets/am4.html";
const AM5 = "https://www.amd.com/en/products/processors/chipsets/am5.html";
const AM5_GUIDE = "https://www.amd.com/content/dam/amd/en/documents/partner-hub/ryzen/amd-socket-am5-quick-reference-guide.pdf";
const INTEL_300 = "https://www.intel.com/content/www/us/en/products/compare.html?productIds=133332%2C133284%2C133348%2C133293%2C125903";
const INTEL_B460 = "https://www.intel.com/content/www/us/en/products/compare.html?productIds=201841%2C201842%2C196646%2C196645";
/** Intel's page for the Z790 gives no yes or no where Rig read it; its overclocking article names the Z790 as one that can. */
const INTEL_Z = "https://www.intel.com/content/www/us/en/support/articles/000097808/processors/intel-core-processors.html";

const all = (url: string): Chipset => ({ cpu: true, memory: true, url });
const memoryOnly = (url: string): Chipset => ({ cpu: false, memory: true, url });
const none = (url: string): Chipset => ({ cpu: false, memory: false, url });

/**
 * By the name on the sheet, without its maker. Left out: what no page says (H770, the Q and W series, A520's and A320's
 * memory), so nothing is claimed about those.
 */
export const CHIPSETS: Record<string, Chipset> = {
  Z370: all(INTEL_300), Z390: all(INTEL_300), H370: none(INTEL_300), B360: none(INTEL_300), H310: none(INTEL_300),
  Z490: all(intel(201834, "Z490")), H470: none(intel(201835, "H470")), B460: none(INTEL_B460), H410: none(INTEL_B460),
  Z590: all(intel(196612, "Z590")), H570: memoryOnly(intel(196613, "H570")), B560: memoryOnly(INTEL_B460), H510: none(INTEL_B460),
  Z690: all(intel(218833, "Z690")), H670: memoryOnly(intel(218831, "H670")), B660: memoryOnly(intel(218832, "B660")), H610: none(intel(218829, "H610")),
  Z790: all(INTEL_Z), B760: memoryOnly(intel(229719, "B760")),
  Z890: all(intel(237777, "Z890")), B860: memoryOnly(intel(241152, "B860")), H810: none(intel(241150, "H810")),
  // AMD's AM4 page has one column for both.
  X570: all(AM4), B550: all(AM4), X470: all(AM4), B450: all(AM4), X370: all(AM4), B350: all(AM4),
  X870E: all(AM5), X870: all(AM5), B850: all(AM5), X670E: all(AM5), X670: all(AM5), B650E: all(AM5_GUIDE), B650: all(AM5_GUIDE),
  B840: memoryOnly(AM5), A620: memoryOnly(AM5), A620A: memoryOnly(AM5),
};

/** The board's chipset by name ("Z370"), and what it allows where a page says. */
export function chipsetOf(l: Facts): { name: string; can?: Chipset } | undefined {
  const name = /\b([A-Z]\d{3}[A-Z]?)\b/.exec(l.text("motherboard.chipset") ?? "")?.[1];
  return name ? { name, ...(CHIPSETS[name] ? { can: CHIPSETS[name] } : {}) } : undefined;
}

export type BoardMaker = "MSI" | "ASUS" | "Gigabyte" | "ASRock";
/** Each value is the way to the setting, as the maker's own BIOS guide writes it. Missing: the guide doesn't name it. */
export interface Menus {
  profile?: string; speed?: string; timings?: string;
  /** Memory controller at the memory's own clock, or half of it. */
  gear?: string; uclk?: string;
  /** What skips training memory at each start, so a bad setting can hide. */
  quick?: string;
  power?: string; curve?: string; pbo?: string; boost?: string; smt?: string; shift?: string;
  url: string;
}

const MENUS: Record<BoardMaker, { intel: Menus; amd: Menus }> = {
  MSI: {
    intel: {
      profile: "OC > Extreme Memory Profile (XMP)", speed: "OC > DRAM Frequency", timings: "OC > Advanced DRAM Configuration", gear: "OC > CPU IMC : DRAM Clock", quick: "Memory Fast Boot",
      power: "OC > Long Duration Power Limit (W)", boost: "OC > Intel Turbo Boost", smt: "OC > Hyper-Threading", shift: "OC > Intel Speed Shift Technology",
      url: "https://download-2.msi.com/archive/mnu_exe/mb/Intel600BIOS.pdf",
    },
    amd: {
      profile: "OC > EXPO or A-XMP", speed: "OC > DRAM Frequency", timings: "OC > Advanced DRAM Configuration", uclk: "OC > UCLK DIV1 MODE", quick: "Memory Context Restore",
      curve: "OC > Advanced CPU Configuration > AMD Overclocking > Curve Optimizer", pbo: "OC > Advanced CPU Configuration > AMD Overclocking > Precision Boost Overdrive",
      boost: "OC > Advanced CPU Configuration > AMD CBS > Core Performance Boost", smt: "OC > Advanced CPU Configuration > AMD Overclocking > SMT Control",
      url: "https://download-2.msi.com/archive/mnu_exe/mb/AMDAM5BIOS.pdf",
    },
  },
  ASUS: {
    intel: {
      profile: "Ai Tweaker > Ai Overclock Tuner", speed: "Ai Tweaker > DRAM Frequency", timings: "Ai Tweaker > DRAM Timing Control", gear: "Ai Tweaker > Memory Controller : DRAM Frequency Ratio", quick: "MRC Fast Boot",
      power: "Ai Tweaker > Internal CPU Power Management > Long Duration Package Power Limit", boost: "Advanced > CPU Configuration > Turbo Mode", smt: "Advanced > CPU Configuration > Hyper-Threading",
      shift: "Advanced > CPU Configuration > CPU - Power Management Control > Intel(R) Speed Shift Technology",
      url: "https://dlcdnets.asus.com/pub/ASUS/mb/LGA1700/ROG_STRIX_B760-I_GAMING_WIFI/E21631_ROG_STRIX_B760_series_BIOS_EM_WEB.pdf",
    },
    amd: {
      profile: "Ai Tweaker > Ai Overclock Tuner", speed: "Ai Tweaker > Memory Frequency", timings: "Ai Tweaker > DRAM Timing Control", uclk: "Ai Tweaker > DRAM Timing Control > UCLK DIV1 MODE",
      curve: "Ai Tweaker > Curve Optimizer", pbo: "Ai Tweaker > Precision Boost Overdrive", boost: "Ai Tweaker > Core Performance Boost",
      url: "https://dlcdnets.asus.com/pub/ASUS/mb/13MANUAL/E25269_AMD_800_Series_BIOS_manual_EM_WEB.pdf",
    },
  },
  Gigabyte: {
    intel: {
      profile: "Tweaker > Extreme Memory Profile (X.M.P.)", speed: "Tweaker > System Memory Multiplier", timings: "Tweaker > Advanced Memory Settings", gear: "Tweaker > Advanced Memory Settings > Gear Mode", quick: "Memory Boot Mode",
      power: "Tweaker > Turbo Power Limits > Power Limit TDP (Watts)",
      url: "https://download.gigabyte.com/FileList/Manual/mb_manual_intel800-bios_e.pdf",
    },
    amd: {
      profile: "Tweaker > XMP/EXPO Profile", speed: "Tweaker > System Memory Multiplier", timings: "Tweaker > Advanced Memory Settings", uclk: "Tweaker > UCLK DIV1 MODE", quick: "Memory Context Restore",
      pbo: "Tweaker > Advanced CPU Settings > Precision Boost Overdrive", boost: "Tweaker > Advanced CPU Settings > Core Performance Boost", smt: "Tweaker > Advanced CPU Settings > SMT Mode",
      url: "https://download.gigabyte.com/FileList/Manual/mb_manual_amd800-bios_e_20260512.pdf",
    },
  },
  ASRock: {
    intel: {
      profile: "OC Tweaker > DRAM Configuration > Load XMP Setting", speed: "OC Tweaker > DRAM Configuration > DRAM Frequency", timings: "OC Tweaker > DRAM Configuration > DRAM Timing Configuration",
      gear: "OC Tweaker > DRAM Configuration > DRAM Gear Mode", quick: "MRC Fast Boot", power: "OC Tweaker > Long Duration Power Limit",
      url: "https://download.asrock.com/Manual/Software/Intel%20H810/Software_BIOS%20Setup%20Guide_English.pdf",
    },
    amd: {
      profile: "OC Tweaker > DRAM Profile Setting", speed: "OC Tweaker > DRAM Frequency", timings: "OC Tweaker > DRAM Timing Configuration", uclk: "OC Tweaker > UCLK DIV1 MODE", quick: "Memory Context Restore",
      smt: "Advanced > CPU Configuration > SMT Mode",
      url: "https://download.asrock.com/Manual/Software/AMD%20B850/Software_BIOS%20Setup%20Guide_English.pdf",
    },
  },
};
/** MSI's 800 series for Intel has its own names (Intel800BIOS_English.pdf). */
const MSI_800: Menus = {
  profile: "Overclocking > Extreme Memory Profile (XMP)", speed: "Overclocking > DRAM Speed", timings: "Overclocking > Advanced DRAM Configuration", quick: "Memory Fast Boot", power: "Overclocking > Long Duration Power Limit (W)",
  url: "https://download-2.msi.com/archive/mnu_exe/mb/Intel800BIOS_English.pdf",
};

export function boardMaker(l: Facts): BoardMaker | undefined {
  const s = l.text("motherboard.maker") ?? "";
  return /micro-star|\bmsi\b/i.test(s) ? "MSI" : /asustek|\basus\b/i.test(s) ? "ASUS" : /gigabyte/i.test(s) ? "Gigabyte" : /asrock/i.test(s) ? "ASRock" : undefined;
}
export const isAmd = (l: Facts) => l.text("cpu.vendor") === "AuthenticAMD";
/** What this board's maker calls its settings. Null for a maker whose guide Rig hasn't read. */
export function menusOf(l: Facts): (Menus & { maker: BoardMaker }) | null {
  const maker = boardMaker(l);
  if (!maker) return null;
  return { maker, ...(maker === "MSI" && /^[ZBH]8\d0/.test(chipsetOf(l)?.name ?? "") && !isAmd(l) ? MSI_800 : MENUS[maker][isAmd(l) ? "amd" : "intel"]) };
}
/** Where the menu names come from. The guides are for one generation, so a name can differ on this board. */
export const guideOf = (m: Menus | null): Basis[] => (m ? [{ kind: "maker", say: "Its maker's BIOS guide. Names can differ by board.", url: m.url }] : []);
