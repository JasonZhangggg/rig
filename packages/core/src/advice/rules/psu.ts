// The power supply: big enough for the card and the processor at their limits, and for the card's short peaks. Watts say
// nothing of a supply's age or quality, so nothing here calls one good.
import { cardOf, processorMost } from "../log";
import { cpuDraw, lowerLimit, powerNeed, REST_WATTS, supplyAsked, type PowerNeed } from "../watts";
import { ORDER, type Advice, type Basis } from "../model";
import { sources, type Rule, type RuleBook } from "../rule";
import type { Facts } from "../facts";
import { isSort } from "../../sheet/readings";

const from = sources({
  nvidia: { url: "https://www.nvidia.com/en-us/geforce/graphics-cards/compare/", what: "Required System Power, card by card", read: "2026-12-24" },
  amd: { url: "https://www.amd.com/content/dam/amd/en/documents/corporate/events/radeon-9000-series-qrg-competitive.pdf", what: "Recommended supply for each RX 9000 card", read: "2026-12-24" },
  amd7900xtx: { url: "https://www.amd.com/en/products/graphics/desktops/radeon/7000-series/amd-radeon-rx-7900xtx.html", what: "800 W", read: "2026-12-24" },
  amd7900xt: { url: "https://www.amd.com/en/products/graphics/desktops/radeon/7000-series/amd-radeon-rx-7900xt.html", what: "750 W", read: "2026-12-24" },
  amd7800xt: { url: "https://www.amd.com/en/products/graphics/desktops/radeon/7000-series/amd-radeon-rx-7800-xt.html", what: "700 W", read: "2026-12-24" },
  amd6700xt: { url: "https://www.amd.com/en/products/graphics/desktops/radeon/6000-series/amd-radeon-rx-6700-xt.html", what: "650 W", read: "2026-12-24" },
  atx: { url: "https://cdrdv2-public.intel.com/336521/336521_Rev2p1a.pdf", what: "How far cards and supplies may peak, tables 3-1 and 3-3", read: "2026-12-24" },
});
/** The page each AMD card's figure is on. */
const AMD_PAGES: [RegExp, string][] = [[/7900 XTX/i, from.amd7900xtx.url], [/7900 XT/i, from.amd7900xt.url], [/7800 XT/i, from.amd7800xt.url], [/6700 XT/i, from.amd6700xt.url]];
const pageOf = (card: string) => (isSort("nvidia", card) ? from.nvidia.url : AMD_PAGES.find(([re]) => re.test(card))?.[1] ?? from.amd.url);

/** What the PC's supply has to stand, as far as its limits can be read. */
export interface SupplyNeed {
  /** The processor's limit, watts. */
  cpu: number;
  /** The card's power limit as it's set. Undefined when its driver doesn't say. */
  card?: number;
  /** Everything at its limit, and the rating that stands the card's short peaks. Only with the card's limit. */
  need?: PowerNeed;
  /** The whole PC's supply the card's maker asks for. */
  asked?: { watts: number; by: "NVIDIA" | "AMD" };
}
/** Undefined for a laptop, and where nothing says what the processor or the card may draw. */
export function supplyNeed(l: Facts): SupplyNeed | undefined {
  const unit = cardOf(l), limit = cpuDraw(l.units("cpu")[0]);
  if (l.input.pc.kind === "laptop" || !unit || !limit) return undefined;
  // A board that lifts the limit lets the processor go past its maker's figure, so what it was seen drawing counts then.
  const cpu = limit.from === "limit" ? limit.watts : Math.max(limit.watts, Math.round(processorMost(l)));
  // Two cards draw together, and a maker's figure is for a PC with one.
  const cards = l.units("gpu").filter((u) => !isSort("builtin", u.name)), limits = cards.map((u) => l.number("gpu.limit.power", u));
  const watts = cards.length > 1 ? undefined : supplyAsked(unit.name), card = limits.every((w) => w && w > 0) ? limits.reduce<number>((n, w) => n + w!, 0) : undefined;
  if (!card && !watts) return undefined;
  return { cpu, ...(card ? { card, need: powerNeed(cpu, card) } : {}), ...(watts ? { asked: { watts, by: isSort("nvidia", unit.name) ? "NVIDIA" : "AMD" } } : {}) };
}

/** "enough": what the maker asks for, or no maker says and it stands the peaks. "covers": under what the maker asks, but it stands the peaks. */
export type SupplyFit = "enough" | "covers" | "tight" | "small";
export function supplyFit(have: number, { need, asked }: Pick<SupplyNeed, "need" | "asked">): SupplyFit {
  if (need && have < need.load) return "small";
  // The maker's figure is for a whole PC with a hungry processor, so meeting it, or the sum with its peaks, is enough.
  if (asked && have >= asked.watts) return "enough";
  return need && have >= need.peak ? (asked ? "covers" : "enough") : "tight";
}

const room: Rule = {
  id: "psu.room",
  advise(l): Advice | null {
    const s = supplyNeed(l), card = cardOf(l), have = l.input.psuWatts;
    if (!s || !card) return null;
    const { cpu, card: now, need } = s, base = { id: "psu.room", part: "psu" as const, title: "Power supply" }, asked = s.asked?.watts, who = s.asked?.by;
    const maker: Basis[] = asked ? [{ kind: "maker", say: `${who} asks for ${asked} W with this card.`, url: pageOf(card.name) }] : [];
    const sum: Basis[] = need ? [
      { kind: "math", say: `Processor ${cpu} + ${l.units("gpu").filter((u) => !isSort("builtin", u.name)).length > 1 ? "cards" : "card"} ${now} + the rest ${REST_WATTS} = ${need.load} W.` },
      { kind: "standard", say: `Intel's ATX guide: the card's short peaks need a ${need.peak} W supply.`, url: from.atx.url },
    ] : [];
    const [first, ...more] = [...maker, ...sum], basis: [Basis, ...Basis[]] = [first, ...more];
    if (!have) return { ...base, state: "waiting", order: ORDER.small, need: "Type the watts from its label", opens: { label: "Open Upgrades", go: "upgrades" }, basis };
    const fit = supplyFit(have, s);
    if (fit === "enough" || fit === "covers") return { ...base, state: "right", order: ORDER.last, is: need ? `${have} W, needs about ${need.load} W` : `${have} W, ${who} asks for ${asked} W`, basis };
    const min = l.number("gpu.limit.powerMin", card), usual = l.number("gpu.limit.powerDefault", card), max = l.number("gpu.limit.powerMax", card);
    const less = now && min && usual && max ? lowerLimit({ now, usual, min, max }) : null, want = asked ?? Math.ceil(need!.peak / 50) * 50;
    return {
      ...base, state: "careful", order: ORDER.safety, set: [{ what: "Supply", now: `${have} W`, to: `${want} W or more` }], gain: "No shutdowns under load", risk: "none",
      why: need ? `${fit === "small" ? "Too small" : "Tight"}: this PC needs about ${need.load} W, more in short peaks.` : undefined,
      steps: less ? [`Until then, set the card's power limit to ${less} W.`, "Then pick a bigger supply."] : ["Pick a bigger supply."],
      test: ["Run Rig's graphics test. The PC should stay on."], undo: ["Nothing in Windows changes."], opens: { label: "See supplies that fit", go: "upgrades" }, basis,
    };
  },
};

export const psuRules: RuleBook = { sources: from, rules: [room] };
