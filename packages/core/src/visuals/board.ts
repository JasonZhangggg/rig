// "Where is my second M.2 slot?", "Which slot does new memory go in?": the board from above with the one spot marked.

import { appLink } from "../appLink";
import { boardUsage, memoryIn, type SlotUse } from "../boardUsage";
import { planUpgrade, type PlanKind } from "../boardPlan";
import type { BoardItem, BoardShape } from "../build";
import { cableGuide } from "../cables";
import type { Manual, DiagramKind } from "../manuals";
import { manualPageFor } from "../boardNames";
import { boardName, listed, ownLayout, placesFor, plainName, printedName, spotName } from "./boardPlace";
import { none, textOf, type Built, type VisualData, type VisualInput, type VisualKind } from "./data";
import type { BoardVisual } from "./types";
import { visualText } from "./words";

const LAPTOP = "Rig has no drawing of a laptop's board. Every maker lays theirs out its own way.";
const TYPICAL = "Rig doesn't have this board's own layout. This is a typical one, so yours may differ.";

const indexedFor = (d: VisualData, kind: Manual["kind"]) => d.manuals.find((m) => m.kind === kind && m.indexed);
/** The page of the board's (or laptop's) manual to ask for instead, as a hint. */
export function pageHint(d: VisualData, item?: BoardItem, kind?: DiagramKind): string | undefined {
  const m = indexedFor(d, d.view.kind === "laptop" ? "laptop" : "motherboard"); if (!m) return undefined;
  const page = item ? manualPageFor(item, m.diagrams) : m.diagrams.find((x) => x.kind === (kind ?? "board-layout"));
  return page ? `Its manual shows it: manual_page with manual_id ${m.id} and page ${page.page}.` : `Its manual may show it: look with search_manuals, then manual_page with manual_id ${m.id}.`;
}

/** The PC's board, or why there's none to draw. */
export async function boardOf(d: VisualData): Promise<BoardShape | Built> {
  if (d.view.kind === "laptop") return none(LAPTOP, pageHint(d));
  return (await d.board()) ?? none("Rig hasn't read which motherboard this PC has yet, so it has no board to show.");
}

/** Only what the drawing needs, so a saved chat stays small. Names that don't read as printed ones are left off. */
const drawn = (b: BoardShape): BoardShape => ({
  model: b.model, source: b.source, form: b.form, w: b.w, h: b.h, color: b.color, layoutFrom: b.layoutFrom,
  items: b.items.map(({ id, label, kind, u, v, w, h, pins, ...i }) => ({ id, name: printedName(i), label, kind, u, v, w, h, ...(pins && kind === "power" ? { pins: { cols: pins.cols, rows: pins.rows } } : {}) })),
});

const KINDS: Partial<Record<BoardItem["kind"], string>> = { m2: "M.2 slots", dimm: "Memory slots", pcie: "Expansion slots", fan: "Fan headers", usb: "Front USB headers", rgb: "Lighting headers", power: "Power plugs", sata: "SATA ports", "front-panel": "Front panel headers", heatsink: "Heatsinks" };
const kindWords = (items: readonly BoardItem[]) => KINDS[items[0].kind] ?? "Connectors";

const lower = (s: string) => s.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());

const inIt = (s: SlotUse | undefined) => (!s || s.state === "unknown" ? "Rig can't see what's in it" : s.state === "free" ? "free" : `in use${s.what ? `, ${s.what}` : ""}`);

/** As many names as fit down one side of the drawing. */
const MOST = 10;

function show(d: VisualData, board: BoardShape, title: string, all: readonly BoardItem[], note: string | undefined, more: readonly (string | undefined)[]): Built {
  const own = ownLayout(board), spots = all.slice(0, MOST), names = spots.map((i) => spotName(i, own)), notes = [note, own ? undefined : TYPICAL].filter(Boolean);
  const visual: BoardVisual = {
    kind: "board", title, sub: boardName(d.view), board: drawn(board), spots: spots.map((i) => i.id), label: listed([...new Set(names)]),
    ...(notes.length ? { note: notes.join(" ") } : {}), open: appLink({ kind: "part", part: "motherboard", tab: "slots" }),
  };
  const said = [...more, own ? undefined : "Slot names here are a typical board's. Don't give one as printed on theirs."].filter(Boolean);
  return { visual, says: [visualText(visual, d), ...said].join("\n") };
}

/** What's in use on the board now, its fans' speeds from the last reading. */
const usageOf = (d: VisualData, board: BoardShape) =>
  (d.view.board ? boardUsage(board, d.view.board, Object.fromEntries((d.view.readings ?? []).flatMap((r) => (r.type === "fan" ? [[r.id, r.value]] : [])))) : []);

/** The slot or header someone names. */
function spot(asked: string, d: VisualData, board: BoardShape): Built {
  const facts = d.view.board, usage = usageOf(d, board), of = (i: BoardItem) => usage.flatMap((g) => g.slots).find((s) => s.id === i.id);
  const guide = cableGuide(board, facts?.gpu);
  if (/(graphics|gpu|video|pci-?e?).*(power|cable|plug)\b|power.*(graphics|gpu|video card)/i.test(asked)) {
    const gpu = guide.cables.find((c) => c.id === "gpu");
    return none(`That plug is on the graphics card, not on the board.${gpu ? ` ${gpu.how}` : ""}`);
  }
  const { items: fits, of: all } = placesFor(asked, board.items, (i) => of(i)?.state === "free"), own = ownLayout(board);
  // A second processor plug is optional, so the one that's needed is the answer.
  const items = fits.length > 1 && fits[0].kind === "power" ? fits.filter((i) => !guide.cables.some((c) => c.to === i.id && c.optional)) : fits;
  if (!items.length) {
    const names = [...new Set((all ?? board.items.filter((i) => !["heatsink", "chipset", "io", "socket"].includes(i.kind))).map((i) => spotName(i, own)))];
    const why = all ? `Rig can't find that one. ${own ? `The ${lower(kindWords(all))} it knows on this board are` : "It doesn't have this board's own layout, and a typical one only has"} ${listed(names)}.`
      : own ? `Rig can't find ${asked} on this board.` : `Rig doesn't have this board's own layout, and a typical one doesn't show ${asked}.`;
    return none(why, [`The names it can mark, as data: ${names.join(", ")}.`, pageHint(d)].filter(Boolean).join(" "));
  }
  const group = usage.find((g) => g.slots.some((s) => s.id === items[0].id)), cable = guide.cables.find((c) => c.to === items[0].id);
  const guessed = group?.key === "m2" && group.slots.length > 1 && !!group.used;
  return show(d, board, items.length > 1 ? kindWords(items) : plainName(items[0]), items, undefined, [
    ...(facts && items[0].kind !== "power" ? items.slice(0, 6).map((i) => `${spotName(i, own)}: ${inIt(of(i))}`) : []), group?.key === "headers" ? undefined : group?.note, guessed ? "Windows doesn't say which M.2 slot a drive is in, so which are free is Rig's guess." : undefined, cable?.how,
  ]);
}

const ADDS: Record<PlanKind, string> = { memory: "Where new memory goes", storage: "Where a new SSD goes", graphics: "Where a graphics card goes" };

/** The slot a new part goes in. */
function adding(kind: PlanKind, d: VisualData, board: BoardShape): Built {
  const facts = d.view.board, own = ownLayout(board), dimms = board.items.filter((i) => i.kind === "dimm").length;
  if (!facts) return none("Rig hasn't read what's plugged into this PC's board yet, so it can't say which slot is free.");
  const seen = kind === "memory" && facts.memory.length > 0 && (own || !facts.memorySlots || facts.memorySlots === dimms);
  if (kind === "memory" && !seen) return none("Windows doesn't say which memory slots are in use on this PC, so Rig can't say which are free.", pageHint(d, undefined, "memory-slots"));
  // A typical board is drawn with a slot per drive, so a full one says nothing of this board.
  if (kind === "storage" && !own) return none("Rig doesn't have this board's own layout, so it can't say which M.2 slot is free.", pageHint(d, undefined, "m2-slots") ?? "They can add the board's manual on its Manual tab in My PC.");
  const usage = usageOf(d, board), plan = planUpgrade(board, usage, kind), spots = plan?.items.flatMap((id) => board.items.filter((i) => i.id === id)) ?? [];
  if (!plan) return none("Rig doesn't know of a slot for that on this board.", pageHint(d));
  const slots = usage.flatMap((g) => g.slots), full = spots.every((i) => ["dimm", "m2"].includes(i.kind) && slots.find((s) => s.id === i.id)?.state === "used");
  if (!spots.length || full) return none(`${plan.title}. ${plan.says}`);
  const check = kind === "memory" && memoryIn(board, facts).guessed ? "Windows doesn't say which slots your memory is in, so check these are empty first." : plan.check;
  return show(d, board, ADDS[kind], spots, check, [`${plan.title}. ${plan.says}`]);
}

const isPlan = (v: string): v is PlanKind => Object.hasOwn(ADDS, v);

export const boardSpot: VisualKind = {
  what: "board",
  answers: "Where is a slot, plug or header on the motherboard? Which slot does new memory, an SSD or a graphics card go in? For what each pin of a small header does, use pins. For the ports on the outside of the PC, use ports.",
  fields: ["place", "add"],
  takes: "place: what to mark, as printed (M2_2, CPU_FAN) or in plain words (second ram slot, front panel header, usb-c front header). add: memory, storage or graphics instead, for the slot a part that isn't in yet goes in. For sticks or drives already in, use place (memory slots).",
  async build(input: VisualInput, d: VisualData) {
    const add = textOf(input.add), place = textOf(input.place), board = await boardOf(d);
    if ("none" in board || "visual" in board) return board;
    if (isPlan(add)) return adding(add, d, board);
    return place ? spot(place, d, board) : none("Rig needs to know which slot or plug to mark.", "Give place or add.");
  },
};
