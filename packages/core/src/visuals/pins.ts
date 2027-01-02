// "How do I plug in the power button?": one small header's pins as they sit on the board, each wire by its plain name.

import { appLink } from "../appLink";
import type { BoardItem } from "../build";
import { pinNumber } from "../headerPins";
import { boardOf, pageHint } from "./board";
import { boardName, listed, placesFor, plainName, printedName } from "./boardPlace";
import { none, textOf, type Built, type VisualData, type VisualInput, type VisualKind } from "./data";
import type { PinsVisual } from "./types";
import { visualText } from "./words";

/** A wire from the case: what people call it, and the name its pins have in Rig's layouts. */
const WIRES: readonly [RegExp, pins: string, plain: string][] = [
  [/power.?(led|light)|pled/i, "Power LED", "Power light"],
  [/(hdd|drive|disk|hard).*(led|light)|activity/i, "HDD LED", "Drive light"],
  [/power|pwr/i, "Power switch", "Power button"],
  [/reset/i, "Reset", "Reset button"],
  [/speaker/i, "Speaker", "Speaker"],
];
const wireOf = (pin: string) => pin.replace(/\s*[+−-]$/, "");
/** "Power LED +" is the + side of the power light. */
const plain = (pin: string) => { const w = WIRES.find(([, p]) => p === wireOf(pin)); return w ? pin.replace(w[1], w[2]) : pin; };
const carries = (i: BoardItem, wire: string) => !!i.pins?.names?.some((n) => wireOf(n) === wire);

async function build(input: VisualInput, d: VisualData): Promise<Built> {
  const asked = textOf(input.place), board = await boardOf(d);
  if ("none" in board || "visual" in board) return board;
  const { items } = placesFor(asked || "front panel", board.items), headers = items.filter((i) => i.pins);
  const wire = WIRES.find(([re, pins]) => re.test(asked) && board.items.some((i) => i.kind === "front-panel" && (carries(i, pins) || i.pins?.from === "manual")));
  const lit = wire && (headers.length === 0 || headers.some((i) => i.kind === "front-panel")) ? wire[1] : undefined;
  const item = (lit && board.items.find((i) => i.kind === "front-panel" && carries(i, lit))) || headers[0];
  if (!item) {
    const with_ = [...new Set(board.items.filter((i) => i.pins?.names).map((i) => printedName(i) || plainName(i)))];
    return none(asked ? `Rig doesn't have the pins of ${asked} on this board.` : "Rig doesn't have the front panel pins of this board.", [`The headers whose pins it has, as data: ${listed(with_)}.`, pageHint(d, undefined, "front-panel")].filter(Boolean).join(" "));
  }
  const p = item.pins!;
  if (!p.names) {
    return p.from === "manual"
      ? none(`${p.maker || "This board's maker"} wires this header its own way, so Rig can't say which pin is which. The board's manual shows it.`, pageHint(d, item) ?? "They can add the board's manual on its Manual tab in My PC.")
      : none("That plug only goes in one way round, so there are no pins to match up.", "board shows where it is.");
  }
  const missing = p.missing ?? [], code = printedName(item);
  const typical = p.from === "typical" ? "This is the layout most boards use. Check your board's manual before you plug anything in." : undefined;
  const visual: PinsVisual = {
    kind: "pins", title: plainName(item), sub: [code, boardName(d.view)].filter(Boolean).join(" on the "), cols: p.cols, rows: p.rows,
    pins: Array.from({ length: p.cols * p.rows }, (_, i) => {
      const gone = missing.includes(i), name = gone ? "" : p.names![i] ?? "";
      return { n: pinNumber(item, i), name: name ? plain(name) : null, ...(gone ? { gone: true as const } : {}), ...(lit && wireOf(name) === lit ? { lit: true as const } : {}) };
    }),
    note: [typical, "Seen from above, with the ports on the back to the left. Pin 1 is square."].filter(Boolean).join(" "),
    open: appLink({ kind: "part", part: "motherboard", tab: "slots" }),
  };
  const led = p.names.some((n) => /LED/.test(n)) ? ["A button's plug goes on either way round. On a light's plug, + is usually the coloured wire, and it only lights the right way round."] : [];
  return { visual, says: [visualText(visual, d), ...led].join("\n") };
}

export const headerPinMap: VisualKind = {
  what: "pins",
  answers: "Which pin is which on a small header? How do I plug in the power button, the reset button or the case's lights? For only where a header is, use board.",
  fields: ["place"],
  takes: "place: the wire to plug in (power button, reset button, power light, drive light, speaker), marked among the others, or a header (JFP1, front audio header, CPU_FAN) for all its pins. Default the front panel header.",
  build,
};
