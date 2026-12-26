// The caches inside graphics chips, which no driver reports. L2 of NVIDIA's and Intel's cards and AMD's Infinity Cache
// are per card, from Wikipedia's GeForce, Radeon RX and Intel Arc pages (CC BY-SA 4.0, read 2026-12-24). AMD's L2 is per
// chip, from Linux' drivers/gpu/drm/amd/amdkfd/kfd_crat.c (MIT). A card whose page leaves its cell unclear isn't here.
import type { GpuCard } from "../../partData";
import { gpuKey } from "../../partNames";

/** MB, by gpuKey. A card sold with two memory widths has one for each. */
const L2: Record<string, number | Record<number, number>> = {
  "gtx 1050 ti": 1, "gtx 1050 3gb": 0.75, "gtx 1060 3gb": 1.5, "gtx 1060 5gb": 1.25, "gtx 1060 6gb": 1.5, "gtx 1070": 2, "gtx 1080 ti": 2.75,
  "gtx 1630": 1, "gtx 1660": 1.5,
  "rtx 2060": 3, "rtx 2060 12gb": 3, "rtx 2060 super": 4, "rtx 2070": 4, "rtx 2070 super": 4, "rtx 2080": 4, "rtx 2080 super": 4, "rtx 2080 ti": 5.5, "titan rtx": 6,
  "rtx 2050 laptop": 2, "rtx 2060 laptop": 3, "rtx 2060 max-q": 3, "rtx 2070 laptop": 4, "rtx 2070 max-q": 4, "rtx 2070 super laptop": 4, "rtx 2070 super max-q": 4, "rtx 2080 laptop": 4, "rtx 2080 max-q": 4, "rtx 2080 super laptop": 4, "rtx 2080 super max-q": 4,
  "rtx 3050": 2, "rtx 3050 8gb": 2, "rtx 3060": { 192: 3, 128: 2 }, "rtx 3060 ti": 4, "rtx 3060 ti gddr6x": 4, "rtx 3070": 4, "rtx 3070 ti": 4, "rtx 3080": 5, "rtx 3080 12gb": 6, "rtx 3080 ti": 6, "rtx 3090": 6, "rtx 3090 ti": 6,
  "rtx 4060": 24, "rtx 4060 ti": 32, "rtx 4060 ti 16gb": 32, "rtx 4070": 36, "rtx 4070 super": 48, "rtx 4080": 64, "rtx 4090 d": 72,
  "rtx 4050 laptop": 12, "rtx 4060 laptop": 32, "rtx 4080 laptop": 48, "rtx 4090 laptop": 64,
  "rtx 5060 ti": 32, "rtx 5070": 48, "rtx 5080": 64, "rtx 5090": 96,
  "arc a310": 4, "arc a350m": 4, "arc a530m": 8, "arc a580": 8, "arc a730m": 12, "arc a750": 16, "arc a770m": 16, "arc b570": 10, "arc b580": 12,
};
const AMD_L2: Record<string, number> = { "Vega 10": 4, "Vega 12": 2, "Vega 20": 8, "Navi 10": 4, "Navi 14": 2, "Navi 21": 4, "Navi 22": 3, "Navi 23": 2, "Navi 24": 1, "Raven Ridge": 1, Renoir: 1, Rembrandt: 2, Raphael: 0.25 };
/** AMD's Infinity Cache, MB. */
const L3: Record<string, number> = {
  "rx 6300": 8, "rx 6400": 16, "rx 6500 xt": 16, "rx 6600": 32, "rx 6600 xt": 32, "rx 6650 xt": 32, "rx 6700": 80, "rx 6700 xt": 96, "rx 6750 gre 10gb": 80, "rx 6750 gre 12gb": 96, "rx 6750 xt": 96, "rx 6800": 128, "rx 6800 xt": 128, "rx 6900 xt": 128, "rx 6950 xt": 128,
  "rx 6300m": 8, "rx 6450m": 16, "rx 6500m": 16, "rx 6550m": 16, "rx 6550s": 16, "rx 6600m": 32, "rx 6600s": 32, "rx 6650m": 32, "rx 6650m xt": 32, "rx 6700m": 80, "rx 6700s": 32, "rx 6800m": 96, "rx 6800s": 32, "rx 6850m xt": 96,
  "rx 7400": 32, "rx 7700": 40, "rx 7700 xt": 48, "rx 7800 xt": 64, "rx 7900 xt": 80, "rx 7900 xtx": 96, "rx 7600s": 32, "rx 7800m": 48, "rx 7900m": 64,
  "rx 9060 xt": 32, "rx 9070": 64, "rx 9070 xt": 64,
};

const of = <T,>(table: Record<string, T>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

export function gpuL2(card: GpuCard): number | undefined {
  const mb = of(L2, gpuKey(card.name));
  return (typeof mb === "object" ? (card.busBits ? mb[card.busBits] : undefined) : mb) ?? of(AMD_L2, card.chip);
}
export const gpuL3 = (card: GpuCard): number | undefined => of(L3, gpuKey(card.name));
