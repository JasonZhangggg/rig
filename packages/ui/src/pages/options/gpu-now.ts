// What the graphics card's three options share: its readings, the figures they're held against, and its link end to end.
import { useMemo } from "react";
import { formatTemp, linkRate, mhzDigits, movesText, parseLink, rebarAdvice } from "@rig/core";
import { useApp, useTempUnit } from "../../state";
import { useFact, useFigure, useSheet, type SheetProps } from "../../components/sheet";
import { useGpuNow } from "../gpu/useGpuNow";
import { STATE_WORDS } from "../gpu/RebarSheet";
import { readingOf } from "./cpu-kit";

export const mhz = (n: number) => mhzDigits(n);
export const one = (n: number) => n.toFixed(1);

export function useCard({ part, main = true }: SheetProps) {
  const { pc } = useApp(), { unit } = useSheet(), inUnit = useTempUnit(), { now, rows } = useGpuNow(part, unit, main);
  const num = { base: useFigure("gpu.clock.base").num, boost: useFigure("gpu.clock.boost").num, memory: useFigure("gpu.clock.memory").num, wasBase: useFigure("gpu.clock.defaultBase").num, wasBoost: useFigure("gpu.clock.defaultBoost").num, wasMemory: useFigure("gpu.clock.defaultMemory").num,
    most: useFigure("gpu.clock.max").num, comes: useFigure("gpu.limit.powerDefault").num, powerMost: useFigure("gpu.limit.powerMax").num, target: useFigure("gpu.limit.temp").num, madeFor: useFigure("gpu.limit.tempMax").num, size: useFact("gpu.memory.size").num };
  const card = parseLink(useFigure("gpu.bus.card").text), slot = parseLink(useFigure("gpu.bus.slot").text), link = parseLink(now.link?.replace(/^(x\d+) (\d)\.\d$/, "$1 PCIe $2") ?? useFact("gpu.bus.now").text), rate = linkRate(link);
  const board = pc.parts?.motherboard?.name, processor = pc.parts?.cpu?.name, rebar = useMemo(() => rebarAdvice(unit, board, processor), [unit, board, processor]);
  const share = card && link && linkRate(link) && linkRate(card) ? linkRate(link)! / linkRate(card)! : undefined;
  const at = (id: string) => readingOf(rows, id)?.reading?.value ?? undefined, reason = rows.find((r) => r.id === "gpu.perfcap" && r.reading?.text !== undefined);
  return {
    now, rows, num, at, card, slot, link, share, moves: rate ? movesText(rate) : undefined, rebar: { say: STATE_WORDS[rebar.state], look: rebar.state === "off" && !rebar.unlisted, off: rebar.state === "off", known: rebar.state !== "unknown" },
    reason, spot: at("gpu.temp.hotspot"), memory: at("gpu.clock.memory"), rpm: Math.max(0, ...now.fans), deg: inUnit === "f" ? "°F" : "°C", temp: (v: number) => formatTemp(v, inUnit, { mark: "none" }), degrees: (v: number) => formatTemp(v, inUnit),
  };
}
export const gen = (l: { lanes: number; gen?: number } | undefined) => (l ? `${l.gen ? `${l.gen}.0 ` : ""}x${l.lanes}` : undefined);
/** What the link is held down to, by the slower of the card and its slot. */
export const slower = (share: number, slot: { gen?: number } | undefined, card: { gen?: number } | undefined) => {
  const by = slot?.gen && card?.gen && slot.gen < card.gen ? `: ${slot.gen}.0 slot` : "";
  return share > .95 ? "Full speed" : `${Math.abs(share - .5) < .05 ? "Half" : `${Math.round(share * 100)}%`} speed${by}`;
};
