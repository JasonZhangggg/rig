// A slot's wiring in a person's words, from the board's specification (BoardItem.spec): how fast it is, where its
// lanes come from, and what it shares lanes with.
import type { BoardItem, BoardShape } from "./build";

/** "PCIe 4.0 x4, from the processor", or nothing when Rig doesn't know the slot's wiring. */
export function specLine(item: BoardItem): string | undefined {
  const s = item.spec;
  if (!s || (!s.gen && !s.lanes && !s.from)) return undefined;
  const speed = [s.gen ? `PCIe ${s.gen}.0` : "PCIe", s.lanes ? `x${s.lanes}` : ""].filter(Boolean).join(" ");
  const from = s.from === "cpu" ? "from the processor" : s.from === "chipset" ? "from the chipset" : "";
  return [speed, from].filter(Boolean).join(", ");
}

/** What a slot shares lanes with, whichever of the two slots the board's record notes it on. */
export function sharesOf(item: BoardItem, board: BoardShape): { with: BoardItem; says: string }[] {
  const out: { with: BoardItem; says: string }[] = [];
  for (const s of item.spec?.shares ?? []) {
    const other = board.items.find((i) => i.id === s.id);
    if (other) out.push({ with: other, says: s.says });
  }
  for (const other of board.items) {
    if (other === item) continue;
    const s = other.spec?.shares?.find((x) => x.id === item.id);
    if (s && !out.some((o) => o.with === other)) out.push({ with: other, says: s.says });
  }
  return out;
}

/** The slot's wiring in a line or two for its card: speed and source, then what it shares. */
export function specLines(item: BoardItem, board: BoardShape): string[] {
  return [specLine(item), ...sharesOf(item, board).map((s) => s.says)].filter((l): l is string => !!l);
}
