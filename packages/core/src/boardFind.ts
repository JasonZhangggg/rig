// The connectors a page names, as a list someone can find one in: what each is for first, its printed code beside it,
// grouped by use. Codes alone ("JCI1") only help someone who knows them already.
import { boardMentions } from "./boardNames";
import { NO_NAME } from "./boardLayout";
import type { BoardItem } from "./build";
import { placesFor, plainName } from "./visuals/boardPlace";

export interface BoardSpot {
  item: BoardItem;
  /** The code as the page prints it, which the board's own record may write another way ("F_PANEL" for JFP1). */
  code: string;
  /** What it is in plain words, or nothing where Rig has only the code. */
  name?: string;
}
export interface SpotGroup { title: string; spots: BoardSpot[] }

/** What people look for, in the order they're listed. */
const GROUPS = ["Power", "Fans", "Case buttons and lights", "USB", "Storage", "Memory", "Expansion slots", "Sound", "Lighting", "Other"] as const;
const groupOf: Record<BoardItem["kind"], (typeof GROUPS)[number]> = {
  power: "Power", fan: "Fans", "front-panel": "Case buttons and lights", usb: "USB", m2: "Storage", sata: "Storage", dimm: "Memory", pcie: "Expansion slots",
  audio: "Sound", rgb: "Lighting", other: "Other", socket: "Other", chipset: "Other", heatsink: "Other", io: "Other",
};

/** In the order people count: SYS_FAN2 before SYS_FAN10. */
const byCode = new Intl.Collator("en", { numeric: true }).compare;
/** Board items in the order the list has them: by what they're for, then by code. */
export const byUse = (items: readonly BoardItem[]): BoardItem[] => [...items].sort((a, b) => GROUPS.indexOf(groupOf[a.kind]) - GROUPS.indexOf(groupOf[b.kind]) || byCode(a.name, b.name));

/** Each connector on the board that the text names, once, grouped by what it's for. */
export function spotsIn(text: string, items: readonly BoardItem[]): SpotGroup[] {
  const spots = new Map<string, BoardSpot>();
  for (const { item, text: code } of boardMentions(text, items)) if (!spots.has(item.id)) spots.set(item.id, { item, code, name: item.label === NO_NAME ? undefined : plainName(item) });
  const all = [...spots.values()].sort((a, b) => byCode(a.code, b.code));
  return GROUPS.flatMap((title) => { const mine = all.filter((s) => groupOf[s.item.kind] === title); return mine.length ? [{ title, spots: mine }] : []; });
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const wordsOf = (s: string) => s.split(/\s+/).map(squash).filter(Boolean);
/** "buttons" starts with "butt", but the 2 of "usb 2" is a whole number: a 24-pin plug isn't it. */
const starts = (word: string, typed: string) => (/^\d+$/.test(typed) ? word === typed : word.startsWith(typed));

/**
 * The ones someone means by what they typed, by the first of these that finds any: the words on the list, so "usb 2" is
 * the USB 2 headers and not a USB 3 one printed JUSB2; part of a code however they join it ("sysfan1"); words Ask knows
 * ("headphones").
 */
export function findSpots(groups: readonly SpotGroup[], asked: string): SpotGroup[] {
  const typed = wordsOf(asked), run = typed.join("");
  if (!run) return [...groups];
  const keep = (hit: (s: BoardSpot, title: string) => boolean) => groups.flatMap((g) => { const spots = g.spots.filter((s) => hit(s, g.title)); return spots.length ? [{ ...g, spots }] : []; });
  const said = keep((s, title) => { const words = wordsOf(`${s.name ?? ""} ${title}`); return typed.every((t) => words.some((w) => starts(w, t))); });
  if (said.length) return said;
  const coded = keep((s) => [s.code, s.item.name, s.name ?? ""].some((n) => squash(n).includes(run)));
  if (coded.length) return coded;
  const meant = new Set(placesFor(asked, groups.flatMap((g) => g.spots.map((s) => s.item))).items);
  return keep((s) => meant.has(s.item));
}
