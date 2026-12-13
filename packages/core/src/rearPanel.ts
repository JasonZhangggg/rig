// The motherboard's rear panel: its ports, from the board's specification (BoardItem.ports), with the screens
// Windows says are on the board's own video out. A screen there while a graphics card is in runs on the processor's
// graphics, which is the one thing on the rear panel worth stopping for.
import type { BoardShape, RearPort } from "./build";
import type { DisplayLink } from "./model";

export interface RearPortUse extends RearPort {
  /** The screens on this port, by name, for a video port. */
  screens: string[];
}

export interface RearPanel {
  /** The board's rear panel item, for lighting it on the board. */
  id: string;
  /** Its ports, empty when Rig has no list of them for this board. */
  ports: RearPortUse[];
  /** Screens on the board's own video out, by name. */
  screens: string[];
  /** Said when a screen is on the board's video out while a graphics card is in. */
  check?: { title: string; says: string };
}

const plugWord: Record<string, string> = { hdmi: "HDMI", displayport: "DisplayPort" };

/** The rear panel's ports and what's on its video out, or null when the board has no rear panel item. */
export function rearPanel(board: BoardShape, displays: DisplayLink[] = [], card?: string): RearPanel | null {
  const io = board.items.find((i) => i.kind === "io");
  if (!io) return null;
  const onBoard = displays.filter((d) => d.onCard === false);
  const left = [...onBoard];
  const ports = (io.ports ?? []).map((p): RearPortUse => {
    const screens = p.plug ? left.filter((d) => d.connection === p.plug) : [];
    for (const s of screens) left.splice(left.indexOf(s), 1);
    return { ...p, screens: screens.map((s) => s.name) };
  });
  const screens = onBoard.map((d) => d.name);
  let check: RearPanel["check"];
  if (card && onBoard.length) {
    const d = onBoard[0];
    const where = d.connection && plugWord[d.connection] ? `the board's ${plugWord[d.connection]} port` : "the board's video out";
    check = {
      title: onBoard.length > 1 ? `${onBoard.length} screens are on the board` : "A screen is on the board",
      says: onBoard.length > 1
        ? `${screens.join(" and ")} are plugged into the board's video out, so they run on the processor's graphics. Plugged into the graphics card, games run much faster on them.`
        : `${d.name} is plugged into ${where}, so it runs on the processor's graphics. Plugged into the graphics card, games run much faster on it.`,
    };
  }
  return { id: io.id, ports, screens, check };
}
