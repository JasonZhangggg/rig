// The Home dashboard as data: which widgets show, where each sits on the grid, and how each looks.
// Stored per account on this device, parsed defensively so an old or broken copy never breaks Home.
export const LAYOUT_VERSION = 3;

export type Kind = "model" | "pc" | "health" | "todo" | "asks" | "week" | "temps" | "fans" | "evenings" | "storage" | "live" | "parts"
  | "trend" | "drives" | "changes" | "events" | "games" | "upgrade" | "drivers" | "logs" | "manuals" | "safety";
export type SizeName = "s" | "m" | "l" | "wide" | "tall" | "full" | "side";
export type Tone = "light" | "dark";
export type Frame = "tile" | "open";
export type Spacing = "tight" | "normal" | "roomy";
export type OptValue = boolean | string | string[];
/** The two grids: 12 columns on a wide screen, 8 on a narrow one. Phones get one column in a list. */
export type Bp = "lg" | "md";

export const COLS: Record<Bp, number> = { lg: 12, md: 8 };

/**
 * Where a widget sits, in grid cells. `i` is the widget's id. `cw` and `ch` are the size the person chose, kept only
 * while the grid shows the tile at another size to close a gap.
 */
export interface Cell { i: string; x: number; y: number; w: number; h: number; cw?: number; ch?: number }

export interface Widget {
  id: string;
  kind: Kind;
  tone: Tone;
  frame: Frame;
  style: string;
  hidden: boolean;
  opts: Record<string, OptValue>;
}

export interface Dashboard {
  v: typeof LAYOUT_VERSION;
  widgets: Widget[];
  /** Each grid's own arrangement. A grid with none follows the wide one. */
  layouts: Partial<Record<Bp, Cell[]>>;
  /** The phone's order, once the person changes it there. */
  phone?: string[];
  spacing: Spacing;
}

/** A list the person picks from on the page, filled from the PC (its fans, its readings). Stored as the labels left out. */
export type Source = "fans" | "stats" | "parts";

/** An option's key, label and, when it only means something in some of the widget's styles, those styles. */
type OptionBase = { key: string; label: string; styles?: string[] };
export type OptionDef =
  | OptionBase & { type: "toggle"; value: boolean }
  | OptionBase & { type: "choice"; value: string; choices: [string, string][] }
  | OptionBase & { type: "set"; value: string[]; source: Source };

/** The 3D widget's styles. A PC widget saved in one of them, from before the 3D view was a widget of its own, becomes one. */
const MODEL = ["showcase", "chips"];

/** Words that name the machine take its noun ("PC" or "laptop", from machineWord in core). */
type Words = string | ((word: string) => string);

export interface KindMeta {
  title: Words;
  /** One line for the Add widget library. */
  blurb: Words;
  /** Columns and rows of the 12 column grid for each preset size. */
  sizes: Partial<Record<SizeName, [number, number]>>;
  size: SizeName;
  /** The smallest and largest the tile may be dragged to, in 12 column cells. */
  min: [number, number];
  max: [number, number];
  styles: [string, string][];
  tone: Tone;
  frame: Frame;
  hidden?: boolean;
  /** Draws a 3D scene, which is costly to resize: it keeps its size while dragged and snaps to a new size rather than animating. */
  heavy?: boolean;
  options: OptionDef[];
}

const said = (x: Words, word: string) => (typeof x === "function" ? x(word) : x);
/** A widget's name, for this machine: "Your laptop" on a laptop. */
export const kindTitle = (k: Kind, word: string) => said(KINDS[k].title, word);
/** A widget's line in the Add widget library, for this machine. */
export const kindBlurb = (k: Kind, word: string) => said(KINDS[k].blurb, word);

export const SIZE_LABEL: Record<SizeName, string> = { s: "Small", m: "Medium", l: "Large", wide: "Wide", tall: "Tall", full: "Full width", side: "Side by side" };

const days: [string, string][] = [["7", "7 days"], ["5", "5 days"], ["3", "3 days"]];

export const KINDS: Record<Kind, KindMeta> = {
  model: {
    title: (w) => `Your ${w} in 3D`, blurb: (w) => `The ${w} in 3D, turning slowly, with heat and exploded views and its temperatures.`,
    sizes: { side: [6, 5], tall: [5, 8], m: [6, 6], l: [8, 8], wide: [12, 6], full: [12, 9] }, size: "l", min: [5, 5], max: [12, 10],
    styles: [["showcase", "Figures beside"]], tone: "light", frame: "open", heavy: true,
    options: [
      { key: "reads", label: "Show temperatures", type: "toggle", value: true },
      { key: "specs", label: "Show part names", type: "toggle", value: true },
      { key: "views", label: "Show heat and exploded buttons", type: "toggle", value: true },
      { key: "spin", label: "Turn slowly", type: "toggle", value: true },
    ],
  },
  pc: {
    title: (w) => `Your ${w}, part by part`, blurb: "Each part with how it's doing against its usual.",
    sizes: { m: [6, 6], side: [6, 6], l: [8, 8], wide: [12, 6], full: [12, 9] }, size: "l", min: [5, 5], max: [12, 10],
    styles: [["parts", "Part by part"]], tone: "light", frame: "open",
    options: [{ key: "specs", label: "Show part names", type: "toggle", value: true }],
  },
  health: {
    title: "Health", blurb: (w) => `One score for how the ${w} is doing, and why.`,
    sizes: { s: [3, 2], m: [4, 2], wide: [6, 2], tall: [4, 4], l: [6, 4] }, size: "m", min: [2, 2], max: [6, 4],
    styles: [["ring", "Ring"], ["number", "Number"]], tone: "light", frame: "tile",
    options: [
      { key: "summary", label: "Show the summary", type: "toggle", value: true },
      { key: "breakdown", label: "Show what the score is made of", type: "toggle", value: false },
      { key: "link", label: "Show the performance link", type: "toggle", value: true },
    ],
  },
  todo: {
    title: "Things to look at", blurb: "What needs a look, the most pressing first.",
    sizes: { m: [4, 4], tall: [4, 6], l: [6, 5], side: [6, 4], wide: [8, 4], full: [12, 3] }, size: "tall", min: [3, 2], max: [12, 6],
    styles: [["list", "List"], ["cards", "Cards"], ["compact", "Compact"]], tone: "light", frame: "open",
    options: [
      { key: "worth", label: "Include things worth knowing", type: "toggle", value: true },
      { key: "count", label: "Show the count", type: "toggle", value: true },
      { key: "foot", label: "Show the safety link", type: "toggle", value: true },
      { key: "asks", label: "Show questions to ask", type: "toggle", value: true },
    ],
  },
  temps: {
    title: "Temperatures", blurb: "Each day's idle, busy and peak temperatures.",
    sizes: { s: [4, 3], m: [5, 5], l: [7, 5], full: [12, 5] }, size: "l", min: [3, 3], max: [12, 7],
    styles: [["caps", "Pills"], ["rows", "Range rows"], ["big", "Big numbers"]], tone: "light", frame: "open",
    options: [
      { key: "days", label: "Days", type: "choice", value: "7", choices: days },
      { key: "idle", label: "Show idle", type: "toggle", value: true },
      { key: "typical", label: "Show busy", type: "toggle", value: true },
      { key: "peak", label: "Show peak", type: "toggle", value: true },
      { key: "figure", label: "Show the hottest", type: "toggle", value: true },
      { key: "legend", label: "Name each row", type: "toggle", value: true },
    ],
  },
  fans: {
    title: "Fans", blurb: "How hard the fans work, and over the last days.",
    sizes: { s: [3, 3], wide: [4, 3], m: [5, 5], l: [7, 5], full: [12, 5] }, size: "m", min: [3, 3], max: [12, 6],
    styles: [["dots", "Dots"], ["bars", "Bars"]], tone: "light", frame: "open",
    options: [
      { key: "span", label: "History", type: "choice", value: "4", choices: [["2", "2 days"], ["4", "4 days"], ["7", "7 days"]] },
      { key: "live", label: "Show live speeds", type: "toggle", value: true },
      { key: "legend", label: "Show the top speed", type: "toggle", value: true },
      { key: "off", label: "Fans to show", type: "set", value: [], source: "fans" },
    ],
  },
  week: {
    title: "This week, day by day", blurb: "What ran each day, for how long, and how hot it got.",
    sizes: { s: [4, 4], m: [5, 5], side: [6, 6], l: [7, 5], wide: [12, 4], full: [12, 5] }, size: "full", min: [4, 4], max: [12, 7],
    styles: [["days", "Days"]], tone: "light", frame: "open", hidden: true,
    options: [
      { key: "days", label: "Days", type: "choice", value: "7", choices: days },
      { key: "games", label: "Show what ran each day", type: "toggle", value: true },
      { key: "figure", label: "Show the hottest", type: "toggle", value: true },
      { key: "summary", label: "Show the hours played", type: "toggle", value: true },
    ],
  },
  // Saved in an older style ("rows", "pills", "thin" or none), it loads as the calendar, the first style (parseWidget).
  evenings: {
    title: "When you played", blurb: "When you played each day, and what.",
    sizes: { s: [4, 3], m: [6, 6], l: [8, 6], wide: [12, 5], full: [12, 6] }, size: "l", min: [4, 3], max: [12, 8],
    styles: [["calendar", "Calendar"], ["clock", "Clock"]], tone: "light", frame: "open",
    options: [
      { key: "hours", label: "Hours", type: "choice", value: "day", choices: [["day", "Whole day"], ["evening", "Evenings"]] },
      { key: "days", label: "Days", type: "choice", value: "7", choices: days },
      { key: "background", label: "Show background tasks", type: "toggle", value: true },
      { key: "total", label: "Show the total", type: "toggle", value: true },
    ],
  },
  asks: {
    title: "Ask Rig", blurb: "Questions to start a chat with one tap.",
    sizes: { s: [3, 3], m: [4, 3], wide: [8, 2], tall: [4, 5] }, size: "m", min: [3, 2], max: [8, 5],
    styles: [["rows", "Rows"], ["chips", "Chips"]], tone: "light", frame: "open",
    options: [
      { key: "count", label: "Questions", type: "choice", value: "3", choices: [["3", "Three"], ["5", "Five"]] },
      { key: "box", label: "Show a box to type in", type: "toggle", value: false },
    ],
  },
  storage: {
    title: "Storage", blurb: "How full the drives are.",
    sizes: { s: [3, 3], m: [4, 3], wide: [6, 3], tall: [4, 5] }, size: "m", min: [2, 2], max: [6, 5],
    styles: [["bar", "Bar"], ["number", "Big number"]], tone: "light", frame: "open",
    options: [{ key: "list", label: "Show each drive", type: "toggle", value: true }],
  },
  live: {
    title: "Readings", blurb: "Temperatures, memory and space.",
    sizes: { s: [3, 3], m: [4, 3], wide: [8, 2], full: [12, 2] }, size: "wide", min: [3, 2], max: [12, 4],
    styles: [["tiles", "Figures"], ["meters", "Meters"], ["list", "List"]], tone: "light", frame: "open", hidden: true,
    options: [
      { key: "notes", label: "Show notes", type: "toggle", value: true },
      { key: "off", label: "Readings to show", type: "set", value: [], source: "stats" },
    ],
  },
  trend: {
    title: "Last hour", blurb: "Temperatures or load as a live chart, the way Performance draws them.",
    sizes: { s: [4, 3], m: [5, 4], wide: [8, 3], l: [7, 5], full: [12, 4] }, size: "wide", min: [3, 3], max: [12, 7],
    styles: [["temps", "Temperatures"], ["load", "Load"]], tone: "light", frame: "open", hidden: true,
    options: [
      { key: "span", label: "Time", type: "choice", value: "60", choices: [["10", "10 minutes"], ["30", "30 minutes"], ["60", "1 hour"]] },
      { key: "cpu", label: "Show the processor", type: "toggle", value: true },
      { key: "gpu", label: "Show the graphics card", type: "toggle", value: true },
      { key: "legend", label: "Show the key", type: "toggle", value: true },
    ],
  },
  drives: {
    title: "Drive health", blurb: "How each drive is holding up: wear, errors and heat.",
    sizes: { s: [3, 3], m: [4, 3], wide: [6, 3], tall: [4, 4] }, size: "m", min: [3, 3], max: [6, 4],
    styles: [["list", "List"], ["meters", "Life left bars"]], tone: "light", frame: "open", hidden: true,
    options: [
      { key: "temps", label: "Show temperatures", type: "toggle", value: true },
      { key: "free", label: "Show free space", type: "toggle", value: true },
    ],
  },
  changes: {
    title: "Changes", blurb: (w) => `The latest changes to the ${w}, and whether each is still on.`,
    sizes: { s: [3, 3], m: [4, 3], wide: [6, 3], tall: [4, 5], l: [6, 5] }, size: "m", min: [3, 3], max: [6, 5],
    styles: [["list", "List"], ["count", "Big number"]], tone: "light", frame: "open", hidden: true,
    options: [
      { key: "undone", label: "Include undone changes", type: "toggle", value: true },
      { key: "who", label: "Show who made each one", type: "toggle", value: true },
    ],
  },
  events: {
    title: "Windows events", blurb: "Crashes, driver resets and other problems Windows logged.",
    sizes: { s: [3, 3], m: [4, 3], wide: [6, 3], tall: [4, 5], l: [6, 5] }, size: "m", min: [3, 3], max: [6, 5],
    styles: [["kinds", "By kind"], ["latest", "Latest first"]], tone: "light", frame: "open", hidden: true,
    options: [
      { key: "days", label: "Days", type: "choice", value: "7", choices: [["7", "7 days"], ["3", "3 days"], ["1", "24 hours"]] },
      { key: "installs", label: "Include updates and installs", type: "toggle", value: false },
    ],
  },
  games: {
    title: "Games", blurb: "What you played most, for how long, and how hot it ran.",
    sizes: { s: [3, 3], m: [4, 4], wide: [6, 4], tall: [4, 6], l: [6, 5] }, size: "m", min: [3, 3], max: [8, 6],
    styles: [["list", "List"], ["top", "Most played"]], tone: "light", frame: "open", hidden: true,
    options: [
      { key: "range", label: "Time", type: "choice", value: "7d", choices: [["7d", "This week"], ["30d", "This month"]] },
      { key: "temps", label: "Show the hottest moment", type: "toggle", value: true },
      { key: "fps", label: "Show frame rates", type: "toggle", value: true },
    ],
  },
  upgrade: {
    title: "Next upgrade", blurb: "Rig's pick for what to upgrade first, and what it gets you.",
    sizes: { s: [3, 3], m: [4, 3], wide: [6, 3], tall: [4, 6], l: [6, 5] }, size: "m", min: [3, 3], max: [6, 6],
    styles: [["pick", "Rig's pick"], ["list", "Every idea"]], tone: "light", frame: "open", hidden: true,
    options: [
      { key: "why", label: "Show why", type: "toggle", value: true },
      { key: "price", label: "Show the price", type: "toggle", value: true },
    ],
  },
  drivers: {
    title: "Drivers", blurb: "The graphics driver and BIOS versions, and how old they are.",
    sizes: { s: [3, 3], m: [4, 3], wide: [6, 3], tall: [4, 4] }, size: "m", min: [3, 3], max: [6, 4],
    styles: [["list", "List"]], tone: "light", frame: "open", hidden: true,
    options: [
      { key: "dates", label: "Show when each was installed", type: "toggle", value: true },
      { key: "ask", label: "Show the check for updates link", type: "toggle", value: true },
    ],
  },
  logs: {
    title: "Recordings", blurb: "What Rig recorded and what each one found.",
    sizes: { s: [3, 3], m: [4, 3], wide: [6, 3], tall: [4, 5], l: [6, 5] }, size: "m", min: [3, 3], max: [6, 5],
    styles: [["list", "List"], ["compact", "Compact"]], tone: "light", frame: "open", hidden: true,
    options: [
      { key: "daily", label: "Include Rig's daily logs", type: "toggle", value: false },
      { key: "found", label: "Show what each found", type: "toggle", value: true },
    ],
  },
  // Off by default: Home stays as it was, and anything here that needs a look already shows in Things to look at.
  safety: {
    title: "Safe and up to date", blurb: "Windows updates, virus protection, the firewall and backup, and what to do if one isn't fine.",
    sizes: { s: [3, 3], m: [4, 4], wide: [6, 3], tall: [4, 5] }, size: "m", min: [3, 3], max: [6, 5],
    styles: [["list", "List"]], tone: "light", frame: "open", hidden: true,
    options: [{ key: "age", label: "Show when it was checked", type: "toggle", value: true }],
  },
  manuals: {
    title: "Manuals", blurb: "The manuals Rig found for your parts, one tap away.",
    sizes: { s: [3, 3], m: [4, 3], wide: [6, 3], tall: [4, 4] }, size: "m", min: [3, 3], max: [6, 4],
    styles: [["list", "List"]], tone: "light", frame: "open", hidden: true,
    options: [{ key: "pages", label: "Show page counts", type: "toggle", value: true }],
  },
  parts: {
    title: "Parts", blurb: "Every part Rig found, by kind.",
    sizes: { m: [4, 4], tall: [4, 6], wide: [8, 3] }, size: "wide", min: [4, 3], max: [12, 7],
    styles: [["list", "List"], ["grid", "Grid"]], tone: "light", frame: "open", hidden: true,
    options: [
      { key: "temps", label: "Show temperatures", type: "toggle", value: true },
      { key: "off", label: "Parts to show", type: "set", value: [], source: "parts" },
    ],
  },
};

/** Default order: the PC leads, then what needs attention, then the week, then the rest. Storage, a card, sits above Ask Rig, whose short list then ends the column instead of leaving a gap above the card. */
export const KIND_ORDER: Kind[] = ["model", "pc", "health", "todo", "week", "temps", "fans", "evenings", "storage", "asks", "live", "parts", "trend", "drives", "changes", "events", "games", "upgrade", "drivers", "safety", "logs", "manuals"];

const isKind = (k: unknown): k is Kind => typeof k === "string" && k in KINDS;
export const kindOf = (i: string): Kind => (isKind(i) ? i : "storage");

// ----- Grid geometry -----

/** A 12 column width in a grid of `cols` columns. */
export function spanFor(w: number, cols: number) {
  if (cols >= 12) return Math.min(w, cols);
  if (cols <= 1) return 1;
  return Math.min(cols, Math.max(2, Math.round((w * cols) / 12)));
}

/** The smallest and largest a widget may be in a grid of `cols` columns. */
export function limits(kind: Kind, cols: number) {
  const { min, max } = KINDS[kind];
  const scale = (w: number) => (cols >= 12 ? w : Math.min(cols, Math.max(2, Math.ceil((w * cols) / 12))));
  return { minW: Math.min(scale(min[0]), cols), maxW: Math.min(scale(max[0]), cols), minH: min[1], maxH: max[1] };
}

/** A preset size as cells of a grid of `cols` columns. */
export function presetCells(kind: Kind, size: SizeName, cols: number): [number, number] {
  const [w, h] = KINDS[kind].sizes[size] ?? KINDS[kind].sizes[KINDS[kind].size]!;
  return [spanFor(w, cols), h];
}

/** The preset a box matches exactly, if any. */
export function presetOf(kind: Kind, w: number, h: number, cols: number): SizeName | null {
  for (const name of Object.keys(KINDS[kind].sizes) as SizeName[]) {
    const [pw, ph] = presetCells(kind, name, cols);
    if (pw === w && ph === h) return name;
  }
  return null;
}

/** The preset nearest a box, so a widget picks its compact or full content at any size. */
export function nearestSize(kind: Kind, w: number, h: number, cols: number): SizeName {
  let best = KINDS[kind].size, d = Infinity;
  for (const name of Object.keys(KINDS[kind].sizes) as SizeName[]) {
    const [pw, ph] = presetCells(kind, name, cols);
    const dd = (pw - w) ** 2 + (ph - h) ** 2;
    if (dd < d) { d = dd; best = name; }
  }
  return best;
}

/** Rows a widget needs for its full content: its shortest preset above Small. Fewer rows get the compact content. */
export function fullRows(kind: Kind) {
  return Math.min(...Object.entries(KINDS[kind].sizes).filter(([name]) => name !== "s").map(([, wh]) => wh[1]));
}

/** A tile narrower than this many pixels shows its widget's small form: its full form has no room for its days. */
const FULL_PX: Partial<Record<Kind, number>> = { temps: 260 };

/** A Small tile dragged this many rows tall has room for the full form after all: Fans' dial would sit alone in a tall card. */
const TALL_ROWS: Partial<Record<Kind, number>> = { fans: 4 };

/** A tile shorter than its widget's full form, or too narrow for it, shows its small form. */
export const showsSmall = (kind: Kind, box: { size: SizeName; rows: number; px: number }) =>
  (box.size === "s" && box.rows < (TALL_ROWS[kind] ?? Infinity)) || box.rows < fullRows(kind) || box.px < (FULL_PX[kind] ?? 0);

/** How a size reads aloud and in the options: the preset's name, or its cells. */
export function sizeLabel(kind: Kind, w: number, h: number, cols: number) {
  const p = presetOf(kind, w, h, cols);
  return p ? SIZE_LABEL[p] : `${w} ${w === 1 ? "column" : "columns"} by ${h} ${h === 1 ? "row" : "rows"}`;
}

const overlaps = (a: Cell, b: Cell) => a.i !== b.i && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const hitsAny = (c: Cell, list: readonly Cell[]) => list.some((o) => overlaps(c, o));
const byRow = (a: Cell, b: Cell) => a.y - b.y || a.x - b.x;
const clone = (cells: readonly Cell[]) => cells.map((c) => ({ ...c }));
/** Cells in the order of `like`, so a layout that ends up where it started is equal to it. */
const inOrder = (cells: readonly Cell[], like: readonly Cell[]) => {
  const at = new Map(like.map((c, k) => [c.i, k]));
  return [...cells].sort((a, b) => (at.get(a.i) ?? 1e9) - (at.get(b.i) ?? 1e9));
};

/** Widget ids top to bottom, left to right: the reading order and the order a phone shows. */
export const orderOf = (cells: readonly Cell[]) => [...cells].sort(byRow).map((c) => c.i);

/** How far past the size the person chose the grid may stretch a tile to close a gap, in cells each way: about one preset size. */
export const STEP = 2;

/** The size the person chose for a tile. The grid shows it up to STEP larger when that closes a gap, or smaller when squeezed. */
export const chosenOf = (c: Cell) => ({ w: c.cw ?? c.w, h: c.ch ?? c.h });

/** A tile at a size the grid picked, still remembering the size the person chose. */
function sized(c: Cell, w: number, h: number, x = c.x, y = c.y): Cell {
  const want = chosenOf(c);
  const out: Cell = { i: c.i, x, y, w, h };
  if (want.w !== w) out.cw = want.w;
  if (want.h !== h) out.ch = want.h;
  return out;
}

/** The largest the grid may stretch a tile: one step past the size the person chose, and never past its limits. */
function reach(c: Cell, cols: number) {
  const lim = limits(kindOf(c.i), cols), want = chosenOf(c);
  return { w: Math.min(lim.maxW, want.w + STEP), h: Math.min(lim.maxH, want.h + STEP) };
}

/** Puts each item in the first free slot, top to bottom, left to right, around any cells already taken. */
export function place(items: readonly { i: string; w: number; h: number }[], cols: number, taken: readonly Cell[] = []): Cell[] {
  const out: Cell[] = [];
  const all = [...taken];
  for (const it of items) {
    const w = Math.min(it.w, cols);
    for (let y = 0, done = false; !done; y++) {
      for (let x = 0; x + w <= cols; x++) {
        const c = { i: it.i, x, y, w, h: it.h };
        if (hitsAny(c, all)) continue;
        out.push(c); all.push(c); done = true;
        break;
      }
    }
  }
  return out;
}

/** Everything as high as it will go, in reading order, the way the grid library compacts. Cells keep the order they came in. */
export function compactUp(cells: readonly Cell[], cols: number): Cell[] {
  const out = clone(cells);
  const done: Cell[] = [];
  for (const c of [...out].sort(byRow)) {
    c.w = Math.max(1, Math.min(c.w, cols));
    c.x = Math.max(0, Math.min(cols - c.w, c.x));
    c.y = Math.max(0, Math.min(c.y, done.reduce((m, o) => Math.max(m, o.y + o.h), 0)));
    while (c.y > 0 && !hitsAny({ ...c, y: c.y - 1 }, done)) c.y--;
    for (let hit = done.find((o) => overlaps(c, o)); hit; hit = done.find((o) => overlaps(c, o))) c.y = hit.y + hit.h;
    done.push(c);
  }
  return out;
}

/** Which cells are taken, and how far down each column reaches. */
function occupancy(cells: readonly Cell[], cols: number) {
  const rows = cells.reduce((n, c) => Math.max(n, c.y + c.h), 0);
  const taken = new Uint8Array(rows * cols), bottom = new Int32Array(cols);
  for (const c of cells) {
    for (let x = Math.max(0, c.x); x < Math.min(cols, c.x + c.w); x++) {
      bottom[x] = Math.max(bottom[x], c.y + c.h);
      for (let y = Math.max(0, c.y); y < c.y + c.h; y++) taken[y * cols + x] = 1;
    }
  }
  return { rows, bottom, busy: (x: number, y: number) => x < 0 || x >= cols || y < 0 || (y < rows && taken[y * cols + x] === 1) };
}

/** How far down tiles start: an open cell above the last tile's top row is a gap; below it, it's just the ragged end of the page. */
const lastTop = (cells: readonly Cell[]) => cells.reduce((n, c) => Math.max(n, c.y), 0);

/** Open cells the dashboard never keeps: any above the top row of its last tile, inside the grid or at its sides. */
export function gapsIn(cells: readonly Cell[], cols: number) {
  const { busy } = occupancy(cells, cols), end = lastTop(cells);
  let n = 0;
  for (let y = 0; y < end; y++) for (let x = 0; x < cols; x++) if (!busy(x, y)) n++;
  return n;
}

/** Gaps, plus a lighter cost for a ragged bottom edge. */
export function holes(cells: readonly Cell[], cols: number) {
  const { bottom } = occupancy(cells, cols);
  const end = Math.max(0, ...bottom);
  return gapsIn(cells, cols) + bottom.reduce((n, b) => n + (end - b) * 0.25, 0);
}

/**
 * What the grid holds steady while it lays tiles down. `fixed` tiles keep their size. `lead` is the tile the person is
 * moving: it takes the spot it's over as soon as the rows above that spot are full, ahead of whatever was there. With
 * `pin` it takes exactly the cell it's given or the layout doesn't count, and the others go around it.
 */
export interface Hold { fixed?: ReadonlySet<string>; lead?: string; pin?: boolean }
const none: ReadonlySet<string> = new Set();

// What each kind of change costs when the grid picks how to fill an open stretch. Sliding sideways is far more jarring
// than rising into room above, a tile squeezed narrower loses more than one stretched a little wider, and a tile that
// jumps ahead of others waiting above it reads as the layout shuffling. The held tile rising above the pointer reads as
// the drop being refused, so the tiles around it fill that room first.
const COST = { side: 1, rise: 0.15, lift: 3, sink: 0.25, jump: 1, stretch: 0.8, squeeze: 2, fill: 0.5 };

/** A layout half laid down: how far down each column is full, the tiles placed, and the tiles still to place. */
interface Laying { sky: number[]; out: Cell[]; rest: Cell[] }

/** The ways to fill the lowest open stretch of a half laid layout, cheapest first. */
function movesFor(st: Laying, cols: number, rank: ReadonlyMap<string, number>, hold: Hold, loose: boolean, wide = false): { cost: number; next: Laying }[] {
  const { fixed = none, lead } = hold;
  const { sky, out, rest } = st;
  const f = Math.min(...sky), a = sky.indexOf(f);
  let b = a;
  while (b < cols && sky[b] === f) b++;
  const room = b - a;
  // How narrow a tile may go: a step under the size chosen, or when nothing else works, as narrow as its limits allow.
  const minW = (c: Cell) => (fixed.has(c.i) ? c.w : Math.max(limits(kindOf(c.i), cols).minW, loose ? 0 : Math.min(c.w, chosenOf(c).w - STEP)));
  const moves: { cost: number; next: Laying }[] = [];
  const raise = (s: number[], c: Cell) => { for (let x = c.x; x < c.x + c.w; x++) s[x] = Math.max(s[x], c.y + c.h); };

  rest.forEach((c, k) => {
    const others = rest.filter((_, j) => j !== k);
    const least = others.length ? Math.min(...others.map(minW)) : 0;
    const lo = minW(c), most = fixed.has(c.i) ? c.w : reach(c, cols).w;
    const ahead = rest.reduce((n, o) => n + (rank.get(o.i)! < rank.get(c.i)! ? 1 : 0), 0);
    const near = c.i === lead && f >= c.y && c.x < b && a < c.x + c.w;
    // Besides its own width and the whole stretch, it may take what's left beside another waiting tile, so two tiles share a row.
    const share = !wide || fixed.has(c.i) ? [] : others.flatMap((o) => [room - o.w, room - minW(o)]);
    for (const w of new Set(fixed.has(c.i) ? [c.w] : [Math.min(c.w, room), Math.min(room, most), ...share])) {
      if (w > room || w < lo || w > most) continue;
      // The spot the held tile claims: under the pointer, or flush with the stretch's end when that would leave a sliver.
      let spot = Math.max(a, Math.min(b - w, c.x));
      if (spot > a && spot - a < least) spot = a;
      else if (b - spot - w > 0 && b - spot - w < least) spot = b - w;
      for (const x of new Set([a, b - w, Math.max(a, Math.min(b - w, c.x))])) {
        const left = x - a, right = b - x - w;
        if ((left && left < least) || (right && right < least)) continue;
        // The held tile takes only the spot nearest the pointer. A tile twice its size or more still waiting there is a wall
        // when the pointer is below its top row or barely over its edge: the held tile goes beside or below it instead.
        const wall = (o: Cell) => o.w * o.h >= 2 * c.w * c.h && overlaps(o, { i: c.i, x, y: f, w, h: c.h })
          && (o.y < c.y || 2 * (Math.min(x + w, o.x + o.w) - Math.max(x, o.x)) < w);
        const claims = near && w <= c.w && x === spot && !others.some(wall);
        const resize = w === c.w ? 0 : w > c.w ? (w - c.w) * COST.stretch * (c.i === lead ? 0.5 : 1) : (c.w - w) * COST.squeeze;
        const shift = Math.abs(c.x - x) * COST.side;
        const cost = claims ? -100 + resize + shift
          : resize + shift + (c.y > f ? (c.y - f) * (c.i === lead ? COST.lift : COST.rise) : (f - c.y) * COST.sink) + (c.i === lead ? 0 : ahead * COST.jump) + rank.get(c.i)! * 1e-3;
        const t = sized(c, w, c.h, x, f), s = [...sky];
        raise(s, t);
        moves.push({ cost, next: { sky: s, out: [...out, t], rest: others } });
      }
    }
  });

  // A tile already on this row beside the stretch widens into it.
  for (const o of out) {
    if (o.y !== f || fixed.has(o.i) || o.w + room > reach(o, cols).w || (o.x + o.w !== a && o.x !== b)) continue;
    const t = sized(o, o.w + room, o.h, o.x === b ? a : o.x), s = [...sky];
    raise(s, t);
    moves.push({ cost: room * o.h * COST.fill, next: { sky: s, out: out.map((p) => (p === o ? t : p)), rest } });
  }
  // The tiles under the stretch grow down to meet the taller columns on both sides.
  const up = Math.min(a > 0 ? sky[a - 1] : Infinity, b < cols ? sky[b] : Infinity);
  const floor = out.filter((o) => o.y + o.h === f && o.x < b && a < o.x + o.w);
  if (f > 0 && up < Infinity && floor.length && floor.reduce((n, o) => n + o.w, 0) === room
    && floor.every((o) => o.x >= a && o.x + o.w <= b && !fixed.has(o.i) && o.h + up - f <= reach(o, cols).h)) {
    const grown = new Map(floor.map((o) => [o, sized(o, o.w, o.h + up - f)]));
    const s = [...sky];
    for (let x = a; x < b; x++) s[x] = up;
    moves.push({ cost: (up - f) * room * COST.fill, next: { sky: s, out: out.map((p) => grown.get(p) ?? p), rest } });
  }
  if (hold.pin) {
    const was = rest.find((c) => c.i === lead);
    if (was) return moves.filter(({ next }) => next.out.every((c) => (c.i === lead ? c.x === was.x && c.y === was.y : !overlaps(c, was)))).sort((p, q) => p.cost - q.cost);
  }
  return moves.sort((p, q) => p.cost - q.cost);
}

/**
 * Lays tiles down one at a time, always into the lowest open stretch of the grid, so no open cell is ever left above a
 * tile: every gap is closed by construction. The tile that goes there is the one whose wanted spot (its x and y in
 * `cells`) is nearest, at its size or up to a step wider or narrower to share a row; or a neighbour on the same row widens
 * into the stretch, or the tiles under it stretch down to meet their neighbours. The cheapest choice is tried first and a
 * dead end, where nothing can fill a stretch, steps back to the next choice. A layout with no gap comes back as it was.
 */
export function settle(cells: readonly Cell[], cols: number, hold: Hold = {}): Cell[] {
  // The cheapest choice at every stretch nearly always works. When it leads to a stretch nothing can fill, the search
  // allows one other choice somewhere along the way, then two, and of the layouts found at that count keeps the cheapest.
  // Tiles narrow at most a step first; only if that can't close every gap may they go as narrow as their limits allow.
  // A wider search also tries splitting rows between tiles and more detours; it costs more, so it runs only when the quick
  // ones find nothing. And the held tile's wish to sit under the pointer can be what makes every layout leave a gap (a big
  // tile pulled below two small ones that can't fill its row): then the pointer gives way, before the slower search.
  const quick = [{ loose: false, wide: false, most: 2, budget: 2500 }, { loose: true, wide: false, most: 2, budget: 2500 }];
  const slow = [{ loose: true, wide: true, most: 4, budget: 1500 }];
  const free: Hold = { fixed: hold.fixed };
  for (const [h, passes] of [[hold, quick], ...(hold.lead ? [[free, quick]] : []), [hold, slow], ...(hold.lead ? [[free, slow]] : [])] as [Hold, typeof quick][]) {
    const found = search(cells, cols, h, passes);
    if (found) return found;
  }
  return fallback(cells, cols, hold);
}

function search(cells: readonly Cell[], cols: number, hold: Hold, passes: { loose: boolean; wide: boolean; most: number; budget: number }[]): Cell[] | null {
  const queue = [...cells].sort((p, q) => byRow(p, q) || (p.i === hold.lead ? -1 : q.i === hold.lead ? 1 : 0));
  const rank = new Map(queue.map((c, k) => [c.i, k]));
  const start: Laying = { sky: Array<number>(cols).fill(0), out: [], rest: queue.map((c) => ({ ...c, w: Math.min(c.w, cols) })) };
  for (const { loose, wide, most, budget: cap } of passes) {
    for (let turns = 0; turns <= most; turns++) {
      let budget = cap, found: Laying | null = null, low = Infinity;
      const lay = (st: Laying, spent: number, left: number) => {
        if (!st.rest.length) { if (spent < low) { low = spent; found = st; } return; }
        if (--budget < 0 || spent >= low) return;
        const ms = movesFor(st, cols, rank, hold, loose, wide);
        for (let k = 0; k < Math.min(ms.length, 1 + left); k++) lay(ms[k].next, spent + ms[k].cost, left - k);
      };
      lay(start, 0, turns);
      if (found) return inOrder((found as Laying).out, cells);
    }
  }
  return null;
}

function fallback(cells: readonly Cell[], cols: number, hold: Hold): Cell[] {
  const queue = [...cells].sort((p, q) => byRow(p, q) || (p.i === hold.lead ? -1 : q.i === hold.lead ? 1 : 0));
  const rank = new Map(queue.map((c, k) => [c.i, k]));
  const start: Laying = { sky: Array<number>(cols).fill(0), out: [], rest: queue.map((c) => ({ ...c, w: Math.min(c.w, cols) })) };
  // No way found without a gap: the cheapest choice each time, and where nothing fits, the first tile waiting goes where it fits.
  let st = start;
  while (st.rest.length) {
    const m = movesFor(st, cols, rank, hold, true)[0];
    if (m) { st = m.next; continue; }
    const [c, ...rest] = st.rest;
    const w = Math.min(c.w, cols), x = Math.max(0, Math.min(cols - w, c.x));
    const t = { ...c, w, x, y: Math.max(...st.sky.slice(x, x + w)) }, sky = [...st.sky];
    for (let k = x; k < x + w; k++) sky[k] = t.y + t.h;
    st = { sky, out: [...st.out, t], rest };
  }
  return inOrder(st.out, cells);
}

/** Keeps a box inside the grid and inside its widget's limits. */
export function clampCell(c: Cell, cols: number): Cell {
  const lim = limits(kindOf(c.i), cols);
  const w = Math.max(lim.minW, Math.min(lim.maxW, Math.round(c.w)));
  const h = Math.max(lim.minH, Math.min(lim.maxH, Math.round(c.h)));
  return { i: c.i, w, h, x: Math.max(0, Math.min(cols - w, Math.round(c.x))), y: Math.max(0, Math.round(c.y)) };
}

/**
 * The cell a dragged tile is over, from where it is in cells (fractions and all), kept inside the grid for a tile `maxX`
 * cells from the right edge. It only moves on once the tile is `slack` of a cell past the halfway line, so a pointer
 * resting on a line, or a hand that shakes there, never flips the drop spot back and forth.
 */
export function stickyCell(prev: { x: number; y: number }, fx: number, fy: number, maxX: number, slack = 0.2) {
  const x = Math.max(0, Math.min(maxX, fx)), y = Math.max(0, fy);
  return {
    x: Math.abs(x - prev.x) > 0.5 + slack ? Math.round(x) : prev.x,
    y: Math.abs(y - prev.y) > 0.5 + slack ? Math.round(y) : prev.y,
  };
}

const reshape = (a: readonly Cell[], b: readonly Cell[], skip: string) => {
  let n = 0, moved = 0;
  for (const c of b) {
    const o = a.find((x) => x.i === c.i);
    if (!o || c.i === skip) continue;
    n += Math.abs(o.w - c.w) + Math.abs(o.h - c.h);
    // A big tile jumping away is far more jarring than a small one, so how far each moves counts by its area.
    moved += (Math.abs(o.x - c.x) + Math.abs(o.y - c.y)) * o.w * o.h;
  }
  return n * 0.6 + moved * 0.006;
};

/**
 * Where everything goes while `id` is dragged to cell (x, y) of a layout that was `base` when the drag began.
 * Worked out from `base` every time, so dragging back undoes what dragging over did. The dragged tile takes the spot
 * at the size the person chose, narrowing to share a row when it must; the others keep their order around it.
 */
export function dragFlow(base: readonly Cell[], id: string, x: number, y: number, cols: number, adapt = !KINDS[kindOf(id)].heavy, pointer?: number): Cell[] {
  const me = base.find((c) => c.i === id);
  if (!me) return clone(base);
  const home = me.x === x && me.y === y;
  const want = chosenOf(me);
  const held: Cell = home || !adapt ? { ...me } : { i: id, x, y, w: want.w, h: want.h };
  held.x = Math.max(0, Math.min(cols - held.w, x));
  held.y = Math.max(0, y);
  // Held with the pointer over a narrower tile in another row, it takes that tile's place at that tile's width, shrinking
  // as far as its limits allow, the way a medium tile already slips into a small column. Two tiles on one row just swap.
  const under = pointer === undefined ? undefined : base.find((o) => o.i !== id && o.x <= pointer && pointer < o.x + o.w
    && o.y <= held.y && held.y < o.y + o.h && !(o.y < me.y + me.h && me.y < o.y + o.h));
  if (adapt && under && under.w < held.w && under.w >= limits(kindOf(id), cols).minW) {
    held.x = under.x; held.y = under.y; held.w = under.w;
  }
  // Past the end of Home it goes to the foot of the tiles left, under the pointer, instead of finding no spot there.
  const left = settle(base.filter((c) => c.i !== id), cols);
  const foot = Math.max(0, ...left.filter((o) => o.x < held.x + held.w && held.x < o.x + o.w).map((o) => o.y + o.h));
  if (held.y > foot) held.y = foot;
  // Held over the middle of a tile twice its size or more, it goes to whichever of that tile's sides or its foot is
  // nearest, instead of wherever the rest leave room, which can be the end of the page.
  const wallAt = (x: number, y: number) => {
    const box = { ...held, x, y };
    return base.find((o) => o.i !== id && o.w * o.h >= 2 * held.w * held.h && o.y < y && overlaps(o, box)
      && 2 * (Math.min(x + held.w, o.x + o.w) - Math.max(x, o.x)) >= held.w);
  };
  const wall = wallAt(held.x, held.y);
  if (wall) {
    const spots = [{ x: wall.x - held.w, y: held.y }, { x: wall.x + wall.w, y: held.y }, { x: held.x, y: wall.y + wall.h }]
      .filter((p) => p.x >= 0 && p.x < cols && !wallAt(p.x, p.y));
    const to = spots.sort((p, q) => Math.abs(p.x - held.x) + Math.abs(p.y - held.y) - Math.abs(q.x - held.x) - Math.abs(q.y - held.y))[0];
    if (to) { held.x = to.x; held.y = to.y; }
  }
  return wholeOr(base, settle(base.map((c) => (c.i === id ? held : c)), cols, { lead: id, fixed: adapt ? none : new Set([id]) }), cols);
}

/** A change no layout can take without a gap, which only a crowded Home comes to, leaves everything where it was. */
const wholeOr = (base: readonly Cell[], next: Cell[], cols: number) => (gapsIn(next, cols) && !gapsIn(base, cols) ? clone(base) : next);

/**
 * Where everything goes while `id` is resized to w by h. Tiles that share its column can follow its width and tiles that
 * share its row its height, the way columns and rows do in a document, and a neighbour on its right can give way or take
 * up the room. Whichever leaves the tile where it is and moves the rest least wins. It always keeps the exact size asked for.
 */
function resizeTo(base: readonly Cell[], id: string, w: number, h: number, cols: number): Cell[] {
  const me = base.find((c) => c.i === id)!;
  const r = clampCell({ ...me, w, h }, cols);
  const meet = (a: Cell, b: Cell) => a.y < b.y + b.h && b.y < a.y + a.h;
  // Neighbours follow only as far as a stretch may take them, and remember the size the person chose for them.
  const fits = (o: Cell, ow: number, oh: number) => { const lim = limits(kindOf(o.i), cols), most = reach(o, cols); return ow >= lim.minW && ow <= most.w && oh >= lim.minH && oh <= most.h; };
  const follow = base.flatMap((o) => {
    if (o.i === id || o.x !== me.x + me.w || !meet(o, me)) return [];
    const nx = r.x + r.w, nw = o.x + o.w - nx;
    return fits(o, nw, o.h) ? [sized(o, nw, o.h, nx)] : [];
  });
  const mates = r.h === me.h ? [] : base.flatMap((o) => (o.i !== id && o.y === me.y && o.h === me.h && fits(o, o.w, r.h) ? [sized(o, o.w, r.h)] : []));
  const stack = r.w === me.w ? [] : base.flatMap((o) => (o.i !== id && o.x === me.x && o.w === me.w && !meet(o, me) && fits(o, r.w, o.h) ? [sized(o, r.w, o.h)] : []));
  const shift = (cs: Cell[]) => cs.map((c) => ({ ...c, x: Math.max(0, me.x + me.w - c.w) }));
  const variants: Cell[][] = [[r], [r, ...follow], [r, ...mates], [r, ...stack], [r, ...follow, ...mates.filter((m) => !follow.some((f) => f.i === m.i))]];
  if (r.w < me.w) variants.push(shift([r]), shift([r, ...stack]));
  let best: Cell[] = clone(base), cost = Infinity;
  for (const v of variants) {
    const trial = settle(base.map((c) => v.find((t) => t.i === c.i) ?? c), cols, { lead: id, fixed: new Set([id]) });
    const got = trial.find((c) => c.i === id)!;
    const c = holes(trial, cols) + gapsIn(trial, cols) * 40 + reshape(base, trial, id) + (Math.abs(got.x - me.x) + Math.abs(got.y - me.y)) * 3;
    if (c < cost - 1e-6) { cost = c; best = trial; }
  }
  return best;
}

/**
 * The resize as asked, or when no layout at that size can be whole (a tile one column short of a row with nothing narrow
 * enough to sit beside it), the nearest size that can, so the tile snaps to a size that fits instead of leaving a gap.
 */
export function resizeFlow(base: readonly Cell[], id: string, w: number, h: number, cols: number): Cell[] {
  const me = base.find((c) => c.i === id);
  if (!me) return clone(base);
  const asked = clampCell({ ...me, w, h }, cols);
  const tries = [[0, 0], [1, 0], [-1, 0], [0, 1], [2, 0], [-2, 0], [1, 1], [-1, 1], [0, -1], [3, 0], [-3, 0]]
    .map(([dw, dh]) => clampCell({ ...asked, w: asked.w + dw, h: asked.h + dh }, cols))
    .filter((c, k, all) => all.findIndex((o) => o.w === c.w && o.h === c.h) === k);
  let first: Cell[] | null = null;
  for (const t of tries) {
    const out = resizeTo(base, id, t.w, t.h, cols);
    if (!gapsIn(out, cols)) return out;
    first ??= out;
  }
  return wholeOr(base, first!, cols);
}

/** The edges a resize pulls. The opposite edge stays where it is. */
export interface Pull { left?: boolean; top?: boolean }

/** How a layout with `id` exactly at `box` can look, the one that moves the rest least, or null when none is whole. */
function boxAt(base: readonly Cell[], box: Cell, cols: number): Cell[] | null {
  const me = base.find((c) => c.i === box.i)!;
  const fits = (c: Cell, o: Cell) => { const lim = limits(kindOf(o.i), cols), most = reach(o, cols); return c.w >= lim.minW && c.w <= most.w && c.h >= lim.minH && c.h <= most.h; };
  const to = (pick: (o: Cell) => Cell | null) => base.flatMap((o) => { const c = o.i === box.i ? null : pick(o); return c && fits(c, o) ? [c] : []; });
  const rows = (o: Cell) => o.y < me.y + me.h && me.y < o.y + o.h, across = (o: Cell) => o.x < me.x + me.w && me.x < o.x + o.w;
  // The tiles that touch the edge that moves follow it, the tiles that share its row its height, and its column its width.
  const beside = to((o) => (rows(o) && o.x + o.w === me.x ? sized(o, box.x - o.x, o.h) : rows(o) && o.x === me.x + me.w ? sized(o, o.x + o.w - box.x - box.w, o.h, box.x + box.w) : null));
  const above = to((o) => (across(o) && o.y + o.h === me.y ? sized(o, o.w, box.y - o.y) : null));
  const mates = to((o) => (o.y === me.y && o.h === me.h ? sized(o, o.w, box.h, o.x, box.y) : null));
  const overs = to((o) => (o.y + o.h === me.y ? sized(o, o.w, box.y - o.y) : null));
  const stack = to((o) => (o.x === me.x && o.w === me.w && !rows(o) ? sized(o, box.w, o.h, box.x) : null));
  let best: Cell[] | null = null, cost = Infinity;
  for (const v of [[], beside, above, [...mates, ...overs], stack, [...beside, ...above]]) {
    const want = base.map((c) => (c.i === box.i ? box : v.find((t) => t.i === c.i) ?? c));
    const whole = !gapsIn(want, cols) && !want.some((c) => hitsAny(c, want));
    const trial = whole ? want : search(want, cols, { lead: box.i, fixed: new Set([box.i]), pin: true }, [{ loose: true, wide: false, most: 1, budget: 400 }]);
    if (!trial || gapsIn(trial, cols)) continue;
    const c = holes(trial, cols) + reshape(base, trial, box.i);
    if (c < cost - 1e-6) { cost = c; best = trial; }
  }
  return best;
}

/**
 * Where everything goes while `id` is resized to w by h from its left or its top (or both, or one with the bottom or
 * right). The edge across from the one that's pulled never moves: a size at which it would have to, because nothing can
 * fill the room it leaves, is passed over for the nearest one at which it doesn't.
 */
export function pullFlow(base: readonly Cell[], id: string, w: number, h: number, cols: number, { left, top }: Pull): Cell[] {
  const me = base.find((c) => c.i === id);
  if (!me) return clone(base);
  const lim = limits(kindOf(id), cols), right = me.x + me.w, foot = me.y + me.h;
  const boxOf = (tw: number, th: number): Cell => {
    const bw = Math.max(lim.minW, Math.min(lim.maxW, left ? right : cols - me.x, tw)), bh = Math.max(lim.minH, Math.min(lim.maxH, top ? foot : Infinity, th));
    return { i: id, x: left ? right - bw : me.x, y: top ? foot - bh : me.y, w: bw, h: bh };
  };
  const tries = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [-1, -1], [1, -1], [-1, 1], [3, 0], [-3, 0]]
    // From an edge only its own size changes; from a corner both do.
    .filter(([dw, dh]) => (w !== me.w || !dw) && (h !== me.h || !dh))
    .map(([dw, dh]) => boxOf(w + dw, h + dh))
    .filter((c, k, all) => all.findIndex((o) => o.w === c.w && o.h === c.h) === k);
  for (const box of tries) {
    if (box.w === me.w && box.h === me.h) return clone(base);
    const out = boxAt(base, box, cols);
    if (out) return out;
  }
  return clone(base);
}

/**
 * The same as the grid runs it. A tile at the page's own left edge or top has nothing beyond it to take the room it would
 * leave there, so it gets smaller towards that edge instead: its handle there always does something.
 */
export function pullOrShrink(base: readonly Cell[], id: string, w: number, h: number, cols: number, from: Pull): Cell[] {
  const me = base.find((c) => c.i === id), out = pullFlow(base, id, w, h, cols, from), got = out.find((c) => c.i === id);
  if (!me || !got || got.w !== me.w || got.h !== me.h) return out;
  return (from.left && me.x === 0 && w < me.w) || (from.top && me.y === 0 && h < me.h) ? resizeFlow(base, id, Math.min(w, me.w), Math.min(h, me.h), cols) : out;
}

/** Shows `id` again at its default size, after everything else: at the end of the page, or in a stretch only it fits. */
export function addCell(cells: readonly Cell[], id: string, cols: number): Cell[] {
  const [w, h] = presetCells(kindOf(id), KINDS[kindOf(id)].size, cols);
  const rest = cells.filter((c) => c.i !== id);
  return settle([...rest, { i: id, x: 0, y: rest.reduce((n, c) => Math.max(n, c.y + c.h), 0), w, h }], cols);
}

export type Dir = "left" | "right" | "up" | "down";

/** The cell a tile moves to from the keyboard: one step, or past the tile in the way. Null at an edge. */
export function stepTarget(cells: readonly Cell[], id: string, dir: Dir, cols: number): { x: number; y: number } | null {
  const me = cells.find((c) => c.i === id);
  if (!me) return null;
  const others = cells.filter((c) => c.i !== id);
  const rowsMeet = (o: Cell) => o.y < me.y + me.h && me.y < o.y + o.h;
  const colsMeet = (o: Cell) => o.x < me.x + me.w && me.x < o.x + o.w;
  if (dir === "left" || dir === "right") {
    const nx = me.x + (dir === "left" ? -1 : 1);
    if (nx < 0 || nx + me.w > cols) return null;
    if (!hitsAny({ ...me, x: nx }, others)) return { x: nx, y: me.y };
    const side = others.filter((o) => rowsMeet(o) && (dir === "left" ? o.x + o.w <= me.x : o.x >= me.x + me.w)).sort((a, b) => (dir === "left" ? b.x - a.x : a.x - b.x))[0];
    if (!side) return null;
    return { x: dir === "left" ? side.x : Math.min(cols - me.w, side.x + side.w - me.w), y: me.y };
  }
  if (dir === "up") {
    const above = others.filter((o) => colsMeet(o) && o.y + o.h <= me.y).sort((a, b) => b.y + b.h - (a.y + a.h))[0];
    return above ? { x: me.x, y: above.y } : null;
  }
  const below = others.filter((o) => colsMeet(o) && o.y >= me.y + me.h).sort((a, b) => a.y - b.y)[0];
  return below ? { x: me.x, y: Math.max(me.y + 1, below.y + below.h - me.h) } : null;
}

// ----- Defaults, reading and writing -----

export function defaultOpts(kind: Kind): Record<string, OptValue> {
  return Object.fromEntries(KINDS[kind].options.map((o) => [o.key, Array.isArray(o.value) ? [...o.value] : o.value]));
}

export function defaultWidget(kind: Kind): Widget {
  const m = KINDS[kind];
  return { id: kind, kind, tone: m.tone, frame: m.frame, style: m.styles[0][0], hidden: !!m.hidden, opts: defaultOpts(kind) };
}

/** Lays widgets out in order at the given sizes, packed with no gaps. */
export function packOrder(items: readonly { i: string; size?: SizeName }[], cols: number): Cell[] {
  return settle(place(items.map((it) => { const k = kindOf(it.i); const [w, h] = presetCells(k, it.size ?? KINDS[k].size, cols); return { i: it.i, w, h }; }), cols), cols);
}

/**
 * Home's first layout: each widget's cell on the wide grid (x, y, w, h) and on the narrower one (`md`, 8 columns). The
 * first screen answers whether the PC is fine: the 3D PC at the left, and beside it what needs a look and what to do
 * about it. Under them a row of figures (the score, the drives, the fans), then the week: its heat, and when it was
 * played on. The PC stands open on the page and the rest sit on tiles. Everything else waits in Add widget.
 */
export const HOME_FIRST: { kind: Kind; cell: [number, number, number, number]; md: [number, number, number, number]; tablet: SizeName; frame: Frame; style?: string; opts?: Record<string, OptValue> }[] = [
  { kind: "model", cell: [0, 0, 8, 6], md: [0, 0, 5, 6], tablet: "wide", frame: "open" },
  { kind: "todo", cell: [8, 0, 4, 6], md: [5, 0, 3, 6], tablet: "l", frame: "tile", opts: { asks: false } },
  { kind: "health", cell: [0, 6, 3, 3], md: [0, 6, 2, 3], tablet: "tall", frame: "tile", style: "ring" },
  { kind: "storage", cell: [3, 6, 4, 3], md: [2, 6, 3, 3], tablet: "m", frame: "tile" },
  // Bars, under day names: a field of dots had to be counted to be read.
  { kind: "fans", cell: [7, 6, 5, 3], md: [5, 6, 3, 3], tablet: "m", frame: "tile", style: "bars" },
  { kind: "temps", cell: [0, 9, 5, 5], md: [0, 9, 3, 5], tablet: "full", frame: "tile", style: "rows" },
  { kind: "evenings", cell: [5, 9, 7, 5], md: [3, 9, 5, 5], tablet: "full", frame: "tile" },
];

/** The wide grid's columns and rows the 3D PC takes when it leads Home on the left. */
const LEAD: [number, number] = [8, 6];

export function defaultDashboard(): Dashboard {
  const first = HOME_FIRST.map((f) => f.kind);
  // These come first, in the order they're read on the page, so a screen reader and the Tab key meet them in that order.
  const widgets = [
    ...HOME_FIRST.map((f): Widget => { const w = defaultWidget(f.kind); return { ...w, hidden: false, frame: f.frame, style: f.style ?? w.style, opts: { ...w.opts, ...f.opts } }; }),
    ...KIND_ORDER.filter((k) => !first.includes(k)).map((k): Widget => ({ ...defaultWidget(k), hidden: true })),
  ];
  const lg = HOME_FIRST.map((f): Cell => ({ i: f.kind, x: f.cell[0], y: f.cell[1], w: f.cell[2], h: f.cell[3] })).sort(byRow);
  // On a phone the PC leads, then what needs a look, so the one thing to act on isn't two screens down under the score;
  // then the rest in the order the right column reads.
  const stacked = ["model", "todo", ...first.filter((k) => k !== "model" && k !== "todo")];
  const md = HOME_FIRST.map((f): Cell => ({ i: f.kind, x: f.md[0], y: f.md[1], w: f.md[2], h: f.md[3] })).sort(byRow);
  return { v: LAYOUT_VERSION, widgets, layouts: { lg, md }, phone: stacked, spacing: "normal" };
}

/** A grid's cells for the widgets that show: its own if it has them, or the wide grid's order at this grid's width. */
export function cellsFor(d: Dashboard, bp: Bp): Cell[] {
  const own = d.layouts[bp];
  if (own) return own;
  const lg = d.layouts.lg ?? [];
  if (bp === "lg") return lg;
  const cols = COLS[bp];
  return settle(place(orderOf(lg).map((i) => {
    const want = chosenOf(lg.find((x) => x.i === i)!);
    return { i, w: Math.max(limits(kindOf(i), cols).minW, spanFor(want.w, cols)), h: want.h };
  }), cols), cols);
}

/**
 * One grid's new arrangement, carried over so the wide and tablet grids never drift apart. A change on the wide grid
 * lets the tablet grid follow it again. A change on the tablet grid is kept there, and the wide grid takes the same
 * order, with a tile resized there at the matching wide size.
 */
export function arrange(d: Dashboard, bp: Bp, cells: Cell[]): Dashboard {
  if (bp === "lg") return { ...d, layouts: { lg: cells } };
  const was = cellsFor(d, "md"), lg = d.layouts.lg ?? [];
  // Each tile wants the same spot, scaled to the wide grid, and keeps its wide size unless it was resized here.
  const wants = cells.map((c) => {
    const now = chosenOf(c), before = was.find((o) => o.i === c.i), wide = lg.find((o) => o.i === c.i);
    const lim = limits(kindOf(c.i), 12);
    const same = (k: "w" | "h") => !!wide && !!before && chosenOf(before)[k] === now[k];
    const w = same("w") ? chosenOf(wide!).w : Math.max(lim.minW, Math.min(lim.maxW, Math.round((now.w * 12) / COLS.md)));
    return { i: c.i, x: Math.min(12 - w, Math.round((c.x * 12) / COLS.md)), y: c.y, w, h: same("h") ? chosenOf(wide!).h : now.h };
  });
  return { ...d, layouts: { lg: settle(wants, 12), md: cells } };
}

/** The phone's order: its own once changed, otherwise the wide grid's reading order. */
export function phoneOrder(d: Dashboard): string[] {
  const shown = d.widgets.filter((w) => !w.hidden).map((w) => w.id);
  const base = d.phone ?? orderOf(d.layouts.lg ?? []);
  return [...base.filter((i) => shown.includes(i)), ...shown.filter((i) => !base.includes(i))];
}

/** Keeps the stored grids in step with which widgets show: hidden ones leave and the gap closes, shown ones get a place. */
export function syncLayouts(d: Dashboard): Dashboard {
  const shown = d.widgets.filter((w) => !w.hidden).map((w) => w.id);
  const layouts: Partial<Record<Bp, Cell[]>> = {};
  for (const bp of Object.keys(d.layouts) as Bp[]) {
    const cols = COLS[bp], all = d.layouts[bp] ?? [];
    let cells = all.filter((c) => shown.includes(c.i));
    if (cells.length !== all.length) cells = settle(cells, cols);
    for (const i of shown) if (!cells.some((c) => c.i === i)) cells = addCell(cells, i, cols);
    layouts[bp] = cells;
  }
  const phone = d.phone?.filter((i) => shown.includes(i));
  return { ...d, layouts, ...(phone ? { phone: [...phone, ...shown.filter((i) => !phone.includes(i))] } : {}) };
}

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);

function parseOpts(kind: Kind, raw: unknown): Record<string, OptValue> {
  const out = defaultOpts(kind);
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  for (const o of KINDS[kind].options) {
    const v = r[o.key];
    if (o.type === "toggle" && typeof v === "boolean") out[o.key] = v;
    else if (o.type === "choice" && o.choices.some(([c]) => c === v)) out[o.key] = v as string;
    else if (o.type === "set" && Array.isArray(v)) out[o.key] = v.filter((x): x is string => typeof x === "string");
  }
  return out;
}

/** A PC widget saved in a 3D style, or with no style from when 3D was its only one, is now the 3D widget. */
const savedIn3D = (r: Record<string, unknown>) => r.kind === "pc" && (r.style === undefined || MODEL.includes(r.style as string));

function parseWidget(raw: unknown): (Widget & { size: SizeName }) | null {
  if (!raw || typeof raw !== "object") return null;
  const r0 = raw as Record<string, unknown>;
  const r = savedIn3D(r0) ? { ...r0, kind: "model", id: "model" } : r0;
  if (!isKind(r.kind)) return null;
  const m = KINDS[r.kind];
  const base = defaultWidget(r.kind);
  return {
    ...base,
    size: pick(r.size, Object.keys(m.sizes) as SizeName[], m.size),
    tone: pick(r.tone, ["light", "dark"] as const, base.tone),
    frame: pick(r.frame, ["tile", "open"] as const, base.frame),
    style: pick(r.style, m.styles.map(([s]) => s), base.style),
    hidden: typeof r.hidden === "boolean" ? r.hidden : base.hidden,
    opts: parseOpts(r.kind, r.opts),
  };
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** One grid's stored cells, each kept inside the grid and its limits, overlaps pushed apart, gaps closed. */
function parseCells(raw: unknown, shown: readonly string[], cols: number): Cell[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const cells: Cell[] = [];
  for (const raw1 of raw) {
    if (!raw1 || typeof raw1 !== "object") continue;
    const { i, x, y, w, h, cw, ch } = raw1 as Record<string, unknown>;
    if (typeof i !== "string" || !shown.includes(i) || seen.has(i) || !finite(x) || !finite(y) || !finite(w) || !finite(h)) continue;
    seen.add(i);
    const c = clampCell({ i, x, y: Math.min(y, 500), w, h }, cols);
    // A size the person chose is kept only when it's a real size for this widget and inside its limits.
    const lim = limits(kindOf(i), cols);
    const chosen = (v: unknown, now: number, lo: number, hi: number): v is number => finite(v) && Number.isInteger(v) && v >= lo && v <= hi && v !== now;
    // A tile is only ever stretched a step past its chosen size to close a gap, so one stored further out goes back to it.
    if (chosen(cw, c.w, lim.minW, lim.maxW)) { c.cw = cw; if (c.w > cw + STEP) { c.w = cw; delete c.cw; } }
    if (chosen(ch, c.h, lim.minH, lim.maxH)) { c.ch = ch; if (c.h > ch + STEP) { c.h = ch; delete c.ch; } }
    cells.push(c);
  }
  if (!cells.length) return undefined;
  // Overlaps resolve in reading order: a cell that lands on one already kept moves down until it's clear.
  const kept: Cell[] = [];
  for (const c of cells.sort(byRow)) { const t = { ...c }; while (hitsAny(t, kept)) t.y++; kept.push(t); }
  return settle(kept, cols);
}

/**
 * Reads a stored dashboard. Unknown kinds drop out, kinds added since are appended, and bad values fall back to defaults.
 * A first version copy (an ordered list with a size each) is laid out on the grid in that order, at those sizes.
 */
export function parseDashboard(text: string | null): Dashboard {
  const fallback = defaultDashboard();
  if (!text) return fallback;
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return fallback; }
  if (!raw || typeof raw !== "object") return fallback;
  const r = raw as Record<string, unknown>;
  if (r.v !== LAYOUT_VERSION && r.v !== 2 && r.v !== 1) return fallback;
  const seen = new Set<Kind>();
  const parsed: (Widget & { size: SizeName })[] = [];
  const saved = Array.isArray(r.widgets) ? r.widgets : [];
  for (const w of saved) {
    const p = parseWidget(w);
    if (p && !seen.has(p.kind)) { seen.add(p.kind); parsed.push(p); }
  }
  // The 3D widget kept its place under the PC widget's name; the part by part list it was one style of starts hidden.
  const moved = saved.some((w) => w && typeof w === "object" && savedIn3D(w as Record<string, unknown>));
  const rename = (v: unknown) => (moved && Array.isArray(v) ? v.map((c) => (c === "pc" ? "model" : c && typeof c === "object" && (c as Cell).i === "pc" ? { ...c, i: "model" } : c)) : v);
  // A Home saved before the 3D widget existed gets it across the top, with the rest kept as it was below it.
  const arrived = !seen.has("model") && saved.length > 0;
  const BAND = 6;
  for (const k of KIND_ORDER) if (!seen.has(k)) parsed.push({ ...defaultWidget(k), size: KINDS[k].size, ...(k === "pc" && moved ? { hidden: true } : {}) });
  const order = parsed.filter((w) => !w.hidden).sort((a, b) => Number(arrived && b.id === "model") - Number(arrived && a.id === "model"));
  const shown = order.map((w) => w.id);
  const layouts: Partial<Record<Bp, Cell[]>> = {};
  let phone: string[] | undefined;
  if (r.v === 1) layouts.lg = packOrder(order.map((w) => ({ i: w.id, size: w.size })), 12);
  else {
    const rl = r.layouts && typeof r.layouts === "object" ? (r.layouts as Record<string, unknown>) : {};
    for (const bp of ["lg", "md"] as Bp[]) {
      const cells = parseCells(rename(rl[bp]), shown.filter((i) => !(arrived && i === "model")), COLS[bp]);
      if (cells) layouts[bp] = arrived ? [{ i: "model", x: 0, y: 0, w: COLS[bp], h: BAND }, ...cells.map((c) => ({ ...c, y: c.y + BAND }))] : cells;
    }
    layouts.lg ??= packOrder(shown.map((i) => ({ i })), 12);
    const rp = rename(r.phone);
    if (Array.isArray(rp)) phone = [...(arrived ? ["model"] : []), ...rp.filter((i): i is string => typeof i === "string" && shown.includes(i))];
  }
  // A Home saved when the 3D PC stood at the top right, beside the verdict, gets it on the left, with the widgets that were
  // beside and under it placed around it in the order they were in. The narrower grid then follows the wide one.
  if (r.v === 2 && layouts.lg) {
    const lg = layouts.lg, m = lg.find((c) => c.i === "model");
    if (m && m.y === 0 && m.x > 0) {
      const lead: Cell = { i: "model", x: 0, y: 0, w: LEAD[0], h: LEAD[1] };
      const rest = orderOf(lg).filter((i) => i !== "model").map((i) => { const c = chosenOf(lg.find((x) => x.i === i)!); return { i, w: c.w, h: c.h }; });
      layouts.lg = settle([lead, ...place(rest, 12, [lead])], 12);
      layouts.md = undefined;
      phone = ["model", ...(phone ?? orderOf(lg)).filter((i) => i !== "model")];
    }
  }
  const widgets: Widget[] = parsed.map(({ size: _size, ...w }) => w);
  return syncLayouts({
    v: LAYOUT_VERSION, widgets, layouts, ...(phone ? { phone } : {}),
    spacing: pick(r.spacing, ["tight", "normal", "roomy"] as const, fallback.spacing),
  });
}

export const serialize = (d: Dashboard) => JSON.stringify(d);

export const update = (widgets: readonly Widget[], id: string, patch: Partial<Widget>) => widgets.map((w) => (w.id === id ? { ...w, ...patch } : w));
