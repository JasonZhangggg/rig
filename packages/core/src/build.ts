// What the PC physically looks like, for the 3D view: the case, the board and
// where things sit on it, the graphics card, the cooler and the memory, in mm.
//
// Each part says where its shape came from, so the view can be honest about it:
//   detected  Windows named the exact model and Rig knows its size
//   picked    the person chose the model in Rig
//   catalog   Rig matched the name to a model it knows
//   estimated Rig knows the kind of part (a 4070 SUPER) but not the exact card
//   generic   nothing known, a typical part of that kind
//
// Pure: resolveBuild takes what the helper reads plus the person's picks and
// returns the shapes. The catalog is small data, one record per model.

import { msiMagB650TomahawkWifi } from "./boards/msi-mag-b650-tomahawk-wifi";
import { ports, type GpuPorts, type PlugKind } from "./gpuPorts";
import { frontPanelHeader, headerPins } from "./headerPins";

export type ShapeSource = "detected" | "picked" | "catalog" | "estimated" | "generic";

export interface CaseShape {
  model: string; source: ShapeSource;
  /** Outside size, mm: side to side, floor to top, front to back. */
  w: number; h: number; d: number;
  front: "mesh" | "glass" | "solid";
  /** Standard: PSU under a shroud at the bottom. Dual chamber: PSU behind the board tray, glass front and side. */
  layout: "standard" | "dual-chamber";
  color: string;
  /** Fan mounts that hold fans, front to back or left to right. */
  fans: { front: number; top: number; rear: number; side: number; bottom: number; size: 120 | 140 };
  /** Wood strips on the front, like the Fractal North. */
  trim?: string;
  /** Which of the 3D view's drawn designs this case is ("north", "o11-evo", "h5-flow"); missing: a plain case. */
  look?: string;
}

export interface GpuShape {
  model: string; source: ShapeSource;
  /** The model is worked out, not named: Windows says only that the chip's maker made the card (ownBoard). Say it as a guess. */
  likely?: true;
  /** Length, height off the board and thickness, mm. */
  length: number; height: number; thick: number;
  fans: number; fanMm: number;
  shroud: string; backplate: boolean;
  /** The maker's cooler design the 3D view draws ("tuf", "strix", "ventus", "fe"); missing: a plain card. */
  look?: string;
  /** Its display outputs and power plugs, for the card close-up (gpuPorts.ts). */
  ports?: GpuPorts;
}

export interface CoolerShape {
  model: string; source: ShapeSource;
  kind: "tower" | "dual-tower" | "aio" | "low-profile";
  /** Height off the board for an air cooler, mm. */
  height: number;
  fanMm: 120 | 140;
  /** Radiator length for a liquid cooler, mm: 120 mm fans for 120, 240 and 360, 140 mm fans for 140, 280 and 420. */
  radiator?: RadiatorMm;
  /** Fins or pump, and the fans' own color when it isn't the theme's. */
  color: string; fanColor?: string;
  /** The drawn design ("nh-d15", "pa120", "lf3", "wraith"); missing: a plain cooler of its kind. */
  look?: string;
  /** Its own fans are the lit kind ("A-RGB" in its name). */
  lit?: boolean;
}

export type RadiatorMm = 120 | 140 | 240 | 280 | 360 | 420;

/**
 * What Windows can see of the processor cooler. A liquid cooler with its own USB controller (NZXT Kraken, Corsair's
 * H-series and others LibreHardwareMonitor reads) names itself and reports its pump; most coolers report nothing.
 */
export interface CoolerSeen {
  /** The cooler's name as its controller gives it ("NZXT Kraken X63"). */
  name?: string;
  /** It reports a pump or a coolant temperature, so it's a liquid cooler whatever its name says. */
  liquid?: boolean;
  /** What Rig went on, in a few plain words that follow "because" ("something is plugged into the board's pump header (AIO Pump)"). From guessCooler. */
  because?: string;
  /** The board's fan input guessCooler took for the pump, by its sensor name ("Fan #1"). */
  pump?: string;
}

export interface MemoryShape {
  model: string; source: ShapeSource;
  height: number; color: string; rgb: boolean;
  /** The drawn heatspreader ("vengeance", "vengeance-rgb", "dominator"); missing: a plain stick. */
  look?: string;
  /** Slot names that hold a stick ("A2", "B2"). */
  slots: string[];
}

/** One thing on the board, in mm from the board's top rear corner: u toward the front, v down. */
export interface BoardItem {
  id: string;
  /** Printed name ("JFP1"). */
  name: string;
  /** Plain name ("Front panel header"). */
  label: string;
  kind: "socket" | "dimm" | "pcie" | "m2" | "power" | "fan" | "usb" | "front-panel" | "rgb" | "audio" | "sata" | "chipset" | "heatsink" | "io" | "other";
  u: number; v: number; w: number; h: number;
  /** Pin grid for a header: columns along u, rows along v, pin 1 first. names and missing are in grid order. */
  pins?: {
    cols: number; rows: number; missing?: number[]; names?: string[];
    /**
     * Which row of a two-row header holds the odd pins (1, 3, 5…): the first unless 1. A header along the board's
     * bottom edge has them in the row nearer the edge, the lower one, as its manual draws it.
     */
    oddRow?: 1;
    /**
     * Where the names come from: this board's own record ("board"), the layout its maker uses on its boards ("maker"),
     * the layout every board uses for this kind of header ("standard"), the layout most boards use, for a maker Rig
     * has no layout for ("typical"), or nowhere: the maker wires it its own way and only the manual says how ("manual").
     */
    from?: "board" | "maker" | "standard" | "typical" | "manual";
    /** The maker whose layout the names are, with from "maker". */
    maker?: string;
  };
  /** How fast a slot is wired and what it shares, from the board's specification. Missing where Rig doesn't know. */
  spec?: SlotSpec;
  /** The rear panel's ports, left to right as the specification lists them, on the "io" item. Missing where Rig doesn't know. */
  ports?: RearPort[];
}

/** One kind of port on the board's rear panel, as the maker's specification gives it. */
export interface RearPort {
  kind: "video" | "usb" | "network" | "audio";
  /** What it's called on the panel, in plain words ("HDMI", "USB-C 20Gbps", "2.5G LAN"). */
  name: string;
  /** How many of it, when more than one. */
  count?: number;
  /** For a video port, the kind of plug Windows reports, so a screen on it can be matched to it. */
  plug?: "hdmi" | "displayport";
  /** What's worth knowing about it, in a sentence. */
  note?: string;
}

/** A slot's wiring, as the maker's specification gives it. */
export interface SlotSpec {
  /** PCI Express generation: 4 for PCIe 4.0. */
  gen?: number;
  /** Lanes it's wired for, which can be fewer than its length: a full-length slot wired for x2. */
  lanes?: number;
  /** Where its lanes come from: the processor's own, or the chipset's, which share one link to the processor. */
  from?: "cpu" | "chipset";
  /** M.2 drive lengths it takes ("2280", "22110"). */
  sizes?: string[];
  /** Slots it shares lanes with, by item id, each with what happens when both are used. Either slot may carry it. */
  shares?: { id: string; says: string }[];
}

export interface BoardShape {
  model: string; source: ShapeSource;
  form: "atx" | "matx" | "itx" | "eatx";
  /** Board size, mm: front to back, top to bottom. */
  w: number; h: number;
  color: string;
  /** Where each slot and header is. Missing: a typical board of that size. */
  items: BoardItem[];
  /** Where the item positions came from, shown to the person. */
  layoutFrom: string;
  /** Where the BIOS's own controls are, from the board's manual. Missing: Rig has no record of them. */
  bios?: BiosSpots;
}

/** The BIOS's own controls on a board: the button that updates it from a USB stick, and the way to reset its settings. */
export interface BiosSpots {
  /** item: the board item it's on, to show it there. */
  flash?: { name: string; where: string; says: string; item?: string };
  /** A jumper or button, by the name printed beside it. item only where its place on the drawing is known. */
  clear?: { name: string; kind: "jumper" | "button"; how: string; item?: string };
}

export interface BuildShape {
  case: CaseShape; board: BoardShape; gpu?: GpuShape; cooler: CoolerShape; memory: MemoryShape;
  /** Share of the visible parts whose shape is real (detected, picked or catalog), 0 to 1. */
  known: number;
}

/** What the helper reads that bears on shape, plus the person's picks. */
export interface BuildInput {
  /** null: no graphics card (the processor's own graphics). Missing: not known yet, a typical card. */
  gpu?: null | { name: string; /** PCI subsystem vendor id ("1043"), which names the card's maker. */ subsysVendor?: string; subsysId?: string };
  board?: { manufacturer: string; product: string };
  /** The board's layout read from its manual (boardLayout.ts), used when Rig has no record of its own for it. */
  boardLayout?: Omit<BoardShape, "source">;
  memory?: { slotsTotal?: number; modules: { partNumber?: string; manufacturer?: string; slot?: string }[] };
  /** What Windows can see of the processor cooler (coolerSeen). */
  cooler?: CoolerSeen;
  /** The models the person chose in Rig. gpu is a card id from gpus or cardModels, or "unsure:<chip>" when they said they don't know. */
  picks?: Picks;
}

/** cooler is a model from coolers, or "air" or "liquid" when the person only said which kind. */
export interface Picks { case?: string; cooler?: string; gpu?: string }

// ---------- catalog ----------
// Sizes are the makers' own figures where their pages give them (checked 2026-11-22).

export const cases: Record<string, Omit<CaseShape, "source">> = {
  "fractal-north": { model: "Fractal Design North", w: 215, h: 469, d: 447, front: "mesh", layout: "standard", color: "#2b2b2e", fans: { front: 2, top: 0, rear: 1, side: 0, bottom: 0, size: 140 }, trim: "#8a5a35", look: "north" },
  "lianli-o11-evo": { model: "Lian Li O11 Dynamic EVO", w: 285, h: 459, d: 465, front: "glass", layout: "dual-chamber", color: "#1d1e21", fans: { front: 0, top: 3, rear: 1, side: 3, bottom: 3, size: 120 }, look: "o11-evo" },
  "nzxt-h5-flow": { model: "NZXT H5 Flow", w: 227, h: 464, d: 446, front: "mesh", layout: "standard", color: "#ececec", fans: { front: 2, top: 0, rear: 1, side: 0, bottom: 1, size: 120 }, look: "h5-flow" },
};

// Outputs and power plugs are the makers' spec pages (checked 2026-11-23), except the TUF's, which ASUS's page
// didn't show: it's the same as the Strix's on ASUS's RTX 4070 SUPER cards.
const fromSpec = (maker: string) => `From ${maker}'s spec page`;
/**
 * Cards Rig knows. maker is the PCI subsystem vendor id; subsys lists the subsystem ids Windows reports for the
 * card, which pin the exact model, so only then does Rig show its outputs and power plugs on its own.
 */
export const gpus: Record<string, Omit<GpuShape, "source"> & { chip: string; maker: string; subsys?: string[] }> = {
  "asus-tuf-4070s-oc": { model: "ASUS TUF RTX 4070 SUPER OC", chip: "RTX 4070 SUPER", maker: "1043", length: 301, height: 139, thick: 63, fans: 3, fanMm: 92, shroud: "#3a3c40", backplate: true, look: "tuf",
    ports: ports([["hdmi", 2, "2.1a"], ["dp", 3, "1.4a"]], ["16-pin"], "ASUS's list for its RTX 4070 SUPER cards", true) },
  "asus-strix-4070s-oc": { model: "ASUS ROG Strix RTX 4070 SUPER OC", chip: "RTX 4070 SUPER", maker: "1043", length: 339, height: 149, thick: 62, fans: 3, fanMm: 98, shroud: "#2a2b30", backplate: true, look: "strix",
    ports: ports([["hdmi", 2, "2.1a"], ["dp", 3, "1.4a"]], ["16-pin"], fromSpec("ASUS"), true) },
  "msi-ventus2x-4070s-oc": { model: "MSI RTX 4070 SUPER Ventus 2X OC", chip: "RTX 4070 SUPER", maker: "1462", length: 242, height: 125, thick: 43, fans: 2, fanMm: 95, shroud: "#2f3033", backplate: true, look: "ventus",
    ports: ports([["dp", 3, "1.4a"], ["hdmi", 1, "2.1a"]], ["16-pin"], fromSpec("MSI"), true) },
  "nvidia-fe-4070s": { model: "NVIDIA RTX 4070 SUPER Founders Edition", chip: "RTX 4070 SUPER", maker: "10de", length: 244, height: 112, thick: 40, fans: 2, fanMm: 90, shroud: "#2b2c2e", backplate: true, look: "fe",
    ports: ports([["hdmi", 1, "2.1a"], ["dp", 3, "1.4a"]], ["16-pin"], fromSpec("NVIDIA"), true) },
};

/**
 * A typical card's size for each chip, for drawing when the exact card isn't known. No outputs or power plugs:
 * makers' cards of one chip differ in both, so Rig shows those only for a card it knows.
 */
const chipTypical: Record<string, Pick<GpuShape, "length" | "height" | "thick" | "fans" | "fanMm">> = {
  "RTX 4070 SUPER": { length: 270, height: 125, thick: 50, fans: 2, fanMm: 95 },
  "RTX 4090": { length: 340, height: 145, thick: 72, fans: 3, fanMm: 100 },
  "RTX 4060": { length: 200, height: 115, thick: 40, fans: 2, fanMm: 85 },
  "RX 6700 XT": { length: 267, height: 120, thick: 50, fans: 2, fanMm: 95 },
};

export const coolers: Record<string, Omit<CoolerShape, "source">> = {
  "noctua-nh-d15": { model: "Noctua NH-D15", kind: "dual-tower", height: 165, fanMm: 140, color: "#c8ccd1", fanColor: "#d9c4a3", look: "nh-d15" },
  "thermalright-pa120se": { model: "Thermalright Peerless Assassin 120 SE", kind: "dual-tower", height: 155, fanMm: 120, color: "#c9ccd0", fanColor: "#1c1d20", look: "pa120" },
  "arctic-lf3-360": { model: "Arctic Liquid Freezer III 360", kind: "aio", height: 0, fanMm: 120, radiator: 360, color: "#1f2023", look: "lf3" },
  "arctic-lf3-360-argb": { model: "Arctic Liquid Freezer III 360 A-RGB", kind: "aio", height: 0, fanMm: 120, radiator: 360, color: "#1f2023", look: "lf3", lit: true },
  "amd-wraith-prism": { model: "AMD Wraith Prism", kind: "low-profile", height: 93, fanMm: 120, color: "#2a2a2a", look: "wraith" },
};

/** Memory kits named by the start of their part number, which the stick itself reports. */
const memoryFamilies: { prefix: RegExp; model: string; height: number; color: string; rgb: boolean; look: string }[] = [
  { prefix: /^CMK\d+GX5/i, model: "Corsair Vengeance DDR5", height: 35, color: "#1c1c1e", rgb: false, look: "vengeance" },
  { prefix: /^CMH\d+GX5/i, model: "Corsair Vengeance RGB DDR5", height: 44, color: "#1c1c1e", rgb: true, look: "vengeance-rgb" },
  { prefix: /^CMT\d+GX5/i, model: "Corsair Dominator Platinum RGB DDR5", height: 56, color: "#2a2a2c", rgb: true, look: "dominator" },
  { prefix: /^CMP\d+GX5/i, model: "Corsair Dominator Titanium RGB DDR5", height: 57, color: "#3a3b3e", rgb: true, look: "dominator" },
];

/** Board layouts by product name. Positions in mm; see BoardItem. */
export const boards: Record<string, Omit<BoardShape, "source">> = {
  "MAG B650 TOMAHAWK WIFI": msiMagB650TomahawkWifi,
};

// ---------- typical boards ----------

const formSize = { atx: [244, 305], matx: [244, 244], itx: [170, 170], eatx: [277, 305] } as const;

/** A typical ATX layout: where most boards put each thing, from the ATX spacing rules. */
function typicalItems(form: BoardShape["form"], maker?: string, slots?: number): BoardItem[] {
  const [w, h] = formSize[form];
  const sk = { u: form === "itx" ? 85 : 105, v: form === "itx" ? 60 : 72 };
  // A board with two memory slots has A2 and B2, the slots four-slot boards fill first.
  const two = form === "itx" || slots === 2;
  const dimmU = form === "itx" ? [132, 144] : two ? [168, 191] : [158, 168, 181, 191];
  const items: BoardItem[] = [
    { id: "io", name: "Rear I/O", label: "Rear ports", kind: "io", u: 0, v: 8, w: 22, h: 150 },
    { id: "socket", name: "CPU", label: "Processor socket", kind: "socket", u: sk.u - 20, v: sk.v - 20, w: 40, h: 40 },
    { id: "vrm-top", name: "", label: "Power heatsink", kind: "heatsink", u: 52, v: 10, w: form === "itx" ? 70 : 90, h: 18 },
    { id: "vrm-left", name: "", label: "Power heatsink", kind: "heatsink", u: 26, v: 28, w: 20, h: 95 },
    ...dimmU.map((u, i) => ({ id: `dimm-${i}`, name: two ? ["A2", "B2"][i] : ["A1", "A2", "B1", "B2"][i], label: "Memory slot", kind: "dimm" as const, u, v: 14, w: 6, h: 133 })),
    { id: "atx24", name: "ATX_PWR1", label: "24-pin power", kind: "power", u: w - 10, v: 96, w: 8, h: 52, pins: { cols: 2, rows: 12 } },
    { id: "eps", name: "CPU_PWR1", label: "Processor power (8-pin)", kind: "power", u: 30, v: 2, w: 19, h: 9, pins: { cols: 4, rows: 2 } },
    { id: "cpu-fan", name: "CPU_FAN1", label: "Processor fan", kind: "fan", u: 150, v: 4, w: 10, h: 3, pins: headerPins("fan", { wide: true })! },
    { id: "pcie1", name: "PCI_E1", label: "Graphics card slot", kind: "pcie", u: 42, v: form === "itx" ? 140 : 156, w: 89, h: 7 },
  ];
  if (form !== "itx") {
    items.push(
      // Whether it's wired to the processor or the chipset differs from board to board, so a typical board doesn't say.
      { id: "m2-1", name: "M2_1", label: "M.2 slot", kind: "m2", u: 48, v: 132, w: 80, h: 22 },
      { id: "chipset", name: "", label: "Chipset heatsink", kind: "chipset", u: 168, v: 196, w: 45, h: 45 },
      // The front headers sit along the bottom edge on nearly every board: audio at the rear, USB 2 in the middle,
      // the front panel at the front, and the 19-pin USB 3 header on the front edge where its cable reaches.
      { id: "jaud", name: "", label: "Front audio header", kind: "audio", u: 6, v: h - 10, w: 13, h: 5, pins: headerPins("audio", { wide: true, edge: true })! },
      { id: "jusb1", name: "", label: "USB 2 front header", kind: "usb", u: 132, v: h - 10, w: 13, h: 5, pins: headerPins("usb2", { wide: true, edge: true })! },
      { id: "jusb3", name: "", label: "USB 3 front header (19-pin)", kind: "usb", u: w - 8, v: Math.min(186, h - 64), w: 6, h: 25, pins: { cols: 2, rows: 10, missing: [19] } },
    );
  } else {
    // Mini-ITX boards put their front M.2 slot between the socket and the graphics card slot.
    items.push({ id: "m2-1", name: "M2_1", label: "M.2 slot", kind: "m2", u: 48, v: 108, w: 80, h: 22 });
  }
  // Every board has a front panel header, usually in its bottom front corner.
  const fp = frontPanelHeader(maker);
  items.push({ id: "fp", name: fp.name, label: "Front panel header", kind: "front-panel", u: fp.w > 13 ? w - 2 - fp.w : w - 30, v: h - 9, w: fp.w, h: 5, pins: fp.pins });
  return items.filter((i) => i.v + i.h <= h + 1);
}

function typicalBoard(form: BoardShape["form"], model: string, source: ShapeSource, maker?: string, slots?: number): BoardShape {
  const [w, h] = formSize[form];
  return { model, source, form, w, h, color: "#24262a", items: typicalItems(form, maker, slots), layoutFrom: "A typical board this size" };
}

const genericCase: CaseShape = { model: "Your case", source: "generic", w: 227, h: 446, d: 464, front: "mesh", layout: "standard", color: "#e9e9e6", fans: { front: 2, top: 0, rear: 1, side: 0, bottom: 0, size: 120 } };
const genericCooler: CoolerShape = { model: "Processor cooler", source: "generic", kind: "dual-tower", height: 155, fanMm: 120, color: "#2c2d30" };

/** The card's chip from the name Windows gives ("NVIDIA GeForce RTX 4070 SUPER" -> "RTX 4070 SUPER"). */
export function gpuChip(name: string): string | undefined {
  // Intel's names carry trademark signs between the brand and the model ("Intel(R) Arc(TM) B580 Graphics").
  const m = /\b(RTX|GTX|RX|Arc)\s*([A-Z]?\d{3,4})(\s*(Ti SUPER|Ti|SUPER|XTX|XT|GRE))?/i.exec(name.replace(/\((TM|R)\)/gi, ""));
  const brand = m?.[1].toUpperCase() === "ARC" ? "Arc" : m?.[1].toUpperCase();
  return m ? `${brand} ${m[2].toUpperCase()}${m[4] ? " " + m[4].toUpperCase().replace("TI", "Ti") : ""}` : undefined;
}

/**
 * A board's model as Rig's tables key it: MSI boards' names in Windows end with MSI's own code in brackets
 * ("MAG B650 TOMAHAWK WIFI (MS-7D75)"), which the boxes and spec pages leave off.
 */
export function boardModel(product: string): string {
  return product.replace(/\s*\(MS-[0-9A-Z]+\)\s*$/i, "").trim().toUpperCase();
}

/**
 * A board's size from its name. Mini-ITX boards end their chipset in I ("B650I", "X870-I") or say ITX; micro-ATX ones
 * end it in M ("B650M", "B650MT") or say mATX. Anything else is drawn as ATX, the most common size.
 */
function formFromName(product: string): BoardShape["form"] {
  if (/\bITX\b|-I\b|\b[ABHXZ]\d{3}E?I\b/i.test(product)) return "itx";
  if (/\bM\b|M-|MATX|\dM\b|\b[ABHXZ]\d{3}E?M[A-Z]?\b/i.test(product)) return "matx";
  return "atx";
}

/** The cards Rig knows for this chip and maker, for the "Which card is it?" picker. */
export function gpuCandidates(input: NonNullable<BuildInput["gpu"]>) {
  const chip = gpuChip(input.name);
  return Object.entries(gpus).filter(([, g]) => g.chip === chip && sameMaker(g.maker, input.subsysVendor));
}

/** Whether a card's maker id is the one Windows names. Some makers have two ids (XFX), so they're compared by name. */
const sameMaker = (maker: string, vendor?: string) => !vendor || maker === vendor.toLowerCase() || (!!cardMakers[maker] && cardMakers[maker] === cardMakers[vendor.toLowerCase()]);

/** PCI subsystem vendor ids of graphics card makers, so Rig can name the maker when it can't name the model. */
export const cardMakers: Record<string, string> = {
  "1002": "AMD", "10de": "NVIDIA", "1043": "ASUS", "1462": "MSI", "1458": "Gigabyte", "1da2": "Sapphire", "148c": "PowerColor",
  "1682": "XFX", "1eae": "XFX", "1849": "ASRock", "19da": "Zotac", "3842": "EVGA", "1569": "Palit", "10b0": "Gainward", "196e": "PNY", "8086": "Intel",
};

/**
 * Cards Rig knows by name and power plugs but doesn't draw. Plugs are from the makers' spec pages (checked
 * 2026-11-24; the AMD card from amd.com, the Sapphire Nitro+ from TechPowerUp's review). subsys lists the PCI
 * subsystem ids Windows reports for the card, from the PCI ID Repository (pci-ids.ucw.cz, 2026-11-22), which name
 * the exact model. A card with no power listed is one Rig can name but hasn't checked the plugs of.
 */
export interface CardModel { name: string; chip: string; maker: string; subsys?: string[]; power?: PlugKind[]; from?: string }
export const cardModels: Record<string, CardModel> = Object.fromEntries(([
  ["rx6700xt-amd", "AMD's own RX 6700 XT", "1002", 6, ["0e36"], "AMD"],
  ["rx6700xt-sapphire-nitro", "Sapphire Nitro+ RX 6700 XT", "1da2", 6, [], "From TechPowerUp's review"],
  ["rx6700xt-sapphire-pulse", "Sapphire Pulse RX 6700 XT", "1da2", 0, ["445e"], ""],
  ["rx6700xt-powercolor-fighter", "PowerColor Fighter RX 6700 XT", "148c", 6, [], "PowerColor"],
  ["rx6700xt-powercolor-hellhound", "PowerColor Hellhound RX 6700 XT", "148c", 8, [], "PowerColor"],
  ["rx6700xt-powercolor-red-devil", "PowerColor Red Devil RX 6700 XT", "148c", 8, ["2409"], "PowerColor"],
  ["rx6700xt-xfx-swft309", "XFX Speedster SWFT 309 RX 6700 XT", "1eae", 8, [], "XFX"],
  ["rx6700xt-xfx-qick319", "XFX Speedster QICK 319 RX 6700 XT", "1eae", 8, ["6601"], "XFX"],
  ["rx6700xt-asus-dual", "ASUS Dual RX 6700 XT", "1043", 6, [], "ASUS"],
  ["rx6700xt-asus-tuf", "ASUS TUF Gaming RX 6700 XT", "1043", 8, [], "ASUS"],
  ["rx6700xt-asus-strix", "ASUS ROG Strix RX 6700 XT", "1043", 8, [], "ASUS"],
  ["rx6700xt-msi-gaming-x", "MSI Gaming X RX 6700 XT", "1462", 8, [], "MSI"],
  ["rx6700xt-msi-mech2x", "MSI Mech 2X RX 6700 XT", "1462", 8, ["3980"], "MSI"],
  ["rx6700xt-gigabyte-gaming-oc", "Gigabyte Gaming OC RX 6700 XT", "1458", 6, [], "Gigabyte"],
  ["rx6700xt-gigabyte-eagle-oc", "Gigabyte Eagle OC RX 6700 XT", "1458", 6, [], "Gigabyte"],
  ["rx6700xt-asrock-challenger-d", "ASRock Challenger D RX 6700 XT", "1849", 8, ["5210", "5219", "5222"], "ASRock"],
] as const).map(([id, name, maker, second, subsys, from]) => [id, {
  name, chip: "RX 6700 XT", maker, ...(subsys.length ? { subsys: [...subsys] } : {}),
  ...(second ? { power: ["8-pin", second === 6 ? "6-pin" : "8-pin"] as PlugKind[], from: from.startsWith("From ") ? from : fromSpec(from) } : {}),
}]));

/** The PCI vendor id of each graphics chip's maker, by the brand in the chip's name. */
const chipVendor: Record<string, string> = { RTX: "10de", GTX: "10de", RX: "1002", Arc: "8086" };

/**
 * The chip maker's own board: a card whose PCI subsystem vendor is the maker of its chip (10DE on an NVIDIA chip, 1002 on
 * an AMD one) is built by that maker, as NVIDIA's Founders Edition and AMD's own cards are; partners' cards carry their
 * own id. NVIDIA's own cards' power plugs are from its spec pages (checked 2026-12-14): its 12-pin from the RTX 3060 Ti to
 * the 3090, a 16-pin on the 3090 Ti and the RTX 40 and 50 cards.
 */
export function ownBoard(input: NonNullable<BuildInput["gpu"]>): CardModel | undefined {
  const chip = gpuChip(input.name);
  const maker = chip ? chipVendor[chip.split(" ")[0]] : undefined;
  if (!chip || !maker || input.subsysVendor?.toLowerCase() !== maker) return undefined;
  if (maker !== "10de") return { name: `${cardMakers[maker]}'s own ${chip}`, chip, maker };
  const m = /^RTX (\d)0(\d)0( Ti)?/.exec(chip);
  const power: PlugKind[] | undefined = !m ? undefined : +m[1] >= 4 ? ["16-pin"] : m[1] === "3" && m[2] === "9" && m[3] ? ["16-pin"]
    : m[1] === "3" && (+m[2] >= 7 || (m[2] === "6" && m[3])) ? ["12-pin"] : undefined;
  return { name: `NVIDIA ${chip} Founders Edition`, chip, maker, ...(power ? { power, from: fromSpec("NVIDIA") } : {}) };
}

/** One model the card could be, for the "Which card is it?" list. power is missing where Rig hasn't checked its plugs. */
export interface CardChoice { id: string; name: string; maker?: string; power?: PlugKind[] }

/** The models Rig knows for this card's chip, and its maker where Windows names it: the ones it draws, then the rest. */
export function gpuModels(input: NonNullable<BuildInput["gpu"]>): CardChoice[] {
  const chip = gpuChip(input.name);
  if (!chip) return [];
  return [
    ...gpuCandidates(input).map(([id, g]) => ({ id, name: g.model, maker: cardMakers[g.maker], power: g.ports?.power.map((x) => x.kind) })),
    ...Object.entries(cardModels).filter(([, m]) => m.chip === chip && sameMaker(m.maker, input.subsysVendor))
      .map(([id, m]) => ({ id, name: m.name, maker: cardMakers[m.maker], power: m.power })),
  ];
}

/** What a pick means for this card: "unsure" when the person said they don't know, the card's id, or nothing (not asked yet, or a pick for another card). */
export function gpuPick(input: NonNullable<BuildInput["gpu"]>, pick?: string): "unsure" | string | undefined {
  const chip = gpuChip(input.name);
  if (!pick || !chip) return undefined;
  if (pick === `unsure:${chip}`) return "unsure";
  return (gpus[pick]?.chip ?? cardModels[pick]?.chip) === chip ? pick : undefined;
}

/**
 * When Rig can't name the exact card: the power plug layouts the cards it knows of this chip (and maker, where
 * Windows names it) come with, each with the cards that use it. One layout means every card Rig knows agrees,
 * which still isn't the card itself, so it's shown as what those cards have.
 */
export function gpuPowerOptions(input: NonNullable<BuildInput["gpu"]>): { chip?: string; maker?: string; layouts: { power: PlugKind[]; models: string[] }[] } {
  const chip = gpuChip(input.name);
  const maker = input.subsysVendor ? cardMakers[input.subsysVendor.toLowerCase()] : undefined;
  const layouts: { power: PlugKind[]; models: string[] }[] = [];
  for (const { name: full, power } of gpuModels(input)) {
    if (!power?.length) continue;
    // "Sapphire Nitro+", not "Sapphire Nitro+ RX 6700 XT": the chip is said once, above the list.
    const name = chip && full.endsWith(` ${chip}`) ? full.slice(0, -chip.length - 1) : full;
    const same = layouts.find((l) => l.power.join() === power.join());
    if (same) same.models.push(name); else layouts.push({ power, models: [name] });
  }
  return { chip, maker, layouts };
}

/**
 * "DIMM_A2", "A2", "DIMM A2" -> "A2". Many boards count from 0 within a channel instead: "ChannelA-DIMM0" is A1 and
 * "ChannelB-DIMM1" is B2, with "Controller0-" before it on some. A second controller's channels aren't the board's
 * B slots on every board, so those aren't read.
 */
export function slotName(locator?: string) {
  const l = (locator ?? "").trim();
  const m = /^(?:DIMM)?[\s_-]*([AB])[\s_-]*([12])$/i.exec(l);
  if (m) return `${m[1].toUpperCase()}${m[2]}`;
  const c = /^(?:Controller0[\s_-]*)?Channel[\s_-]*([AB])[\s_-]*DIMM[\s_-]*([01])$/i.exec(l);
  return c ? `${c[1].toUpperCase()}${+c[2] + 1}` : undefined;
}

export function memoryFamily(partNumber?: string) {
  if (!partNumber) return undefined;
  return memoryFamilies.find((f) => f.prefix.test(partNumber.trim()));
}

export function resolveBuild(input: BuildInput): BuildShape {
  const picks = input.picks ?? {};
  let c: CaseShape = picks.case && cases[picks.case] ? { ...cases[picks.case], source: "picked" as const } : genericCase;

  // Board: a known layout by product name, or a typical one by size.
  const product = input.board?.product ?? "";
  const known = boards[boardModel(product)];
  const form = formFromName(product);
  const fromManual = input.boardLayout;
  const board: BoardShape = known ? { ...known, source: "detected" } : fromManual ? { ...fromManual, source: "detected" } : typicalBoard(form, product ? `${input.board?.manufacturer} ${product}` : "Motherboard", product ? "estimated" : "generic", input.board?.manufacturer, input.memory?.slotsTotal);

  // Graphics card: the person's pick, the card Windows' ids name, the one card Rig knows for this chip and maker,
  // or a typical card of the chip. Outputs and power plugs come only with the first two, where the model is certain.
  let gpu: GpuShape | undefined;
  if (input.gpu === undefined) gpu = { model: "Graphics card", source: "generic", length: 267, height: 134, thick: 42, fans: 2, fanMm: 95, shroud: "#2f3033", backplate: true };
  else if (input.gpu) {
    const pick = gpuPick(input.gpu, picks.gpu);
    const found = gpuCandidates(input.gpu);
    const id = input.gpu.subsysId?.toLowerCase();
    const chip = gpuChip(input.gpu.name);
    const named = id ? found.find(([, g]) => g.subsys?.includes(id)) : undefined;
    const namedModel = id ? Object.values(cardModels).find((m) => m.chip === chip && sameMaker(m.maker, input.gpu!.subsysVendor) && m.subsys?.includes(id)) : undefined;
    const own = ownBoard(input.gpu);
    const size = chip && chipTypical[chip] ? chipTypical[chip] : { length: 267, height: 134, thick: 42, fans: 2, fanMm: 95 };
    const card = (g: (typeof gpus)[string]) => { const { chip: _c, maker: _m, subsys: _s, ...shape } = g; return shape; };
    // A card Rig only knows by name: a typical card of its chip to draw, with just its power plugs, and no outputs.
    const byName = (m: CardModel, source: ShapeSource): GpuShape => ({ model: m.name, source, ...size, shroud: "#2f3033", backplate: true,
      ports: { ...ports([], m.power ?? [], m.from ?? "", true), outputs: [] } });
    if (pick && pick !== "unsure" && gpus[pick]) gpu = { ...card(gpus[pick]), source: "picked" };
    else if (pick && pick !== "unsure" && cardModels[pick]) gpu = byName(cardModels[pick], "picked");
    else if (named) gpu = { ...card(named[1]), source: "detected" };
    else if (namedModel) gpu = byName(namedModel, "detected");
    else if (own) {
      // The chip maker's own board: drawn as Rig's record of it where it has one, by name otherwise.
      const drawn = found.find(([, g]) => g.maker === own.maker);
      gpu = { ...(drawn ? { ...card(drawn[1]), source: "detected" as const } : byName(own, "detected")), likely: true };
    }
    else gpu = { model: input.gpu.name, source: chip && chipTypical[chip] ? "estimated" : "generic", ...size, shroud: "#2f3033", backplate: true };
  }

  const cooler = resolveCooler(input.cooler, picks.cooler);
  // A case Rig can't see is drawn as one that fits the cooler: a 420 mm radiator needs a case over 520 mm deep or tall.
  if (c === genericCase && (cooler.radiator ?? 0) > 360) c = { ...genericCase, h: 530, d: 530 };

  // Memory: the family from the part number, the sticks from the slots they report.
  const mods = input.memory?.modules ?? [];
  const fam = memoryFamily(mods[0]?.partNumber);
  const dimms = board.items.filter((i) => i.kind === "dimm").map((i) => i.name);
  // Sticks go in the slots they report; a slot name Rig can't read takes the slots boards recommend (A2, B2, then A1, B1).
  const recommended = ["A2", "B2", "A1", "B1"].filter((n) => dimms.includes(n));
  const slots: string[] = [];
  mods.forEach((m) => {
    const named = slotName(m.slot);
    const name = named && dimms.includes(named) && !slots.includes(named) ? named : recommended.find((n) => !slots.includes(n));
    if (name) slots.push(name);
  });
  const memory: MemoryShape = fam
    ? { model: fam.model, source: "detected", height: fam.height, color: fam.color, rgb: fam.rgb, look: fam.look, slots }
    : { model: "Memory", source: mods.length ? "estimated" : "generic", height: 34, color: "#1c1c1e", rgb: false, slots: slots.length ? slots : ["A2", "B2"] };

  const real = (s: ShapeSource) => s === "detected" || s === "picked" || s === "catalog";
  const shapes = [c.source, board.source, cooler.source, memory.source, ...(gpu ? [gpu.source] : [])];
  return { case: c, board, gpu, cooler, memory, known: shapes.filter(real).length / shapes.length };
}

// ---------- coolers ----------

/**
 * The cooler to draw: the person's pick (a model, or just air or liquid), else the one its own controller names (a model
 * Rig knows, or one it can tell the kind of from its name), else a liquid cooler of a typical size when it reports a
 * pump or guessCooler found other signs of one, else a typical air cooler.
 */
function resolveCooler(seen: CoolerSeen | undefined, pick: string | undefined): CoolerShape {
  if (pick && coolers[pick]) return { ...coolers[pick], source: "picked" };
  if (pick === "air") return { ...genericCooler, model: "Air cooler", source: "picked" };
  if (pick === "liquid") {
    const named = seen?.name ? coolerFromName(seen.name) : undefined;
    return named?.kind === "aio" ? { ...named, source: "picked" } : { ...liquidShape("", "Liquid cooler"), source: "picked" };
  }
  const named = seen?.name ? coolerFromName(seen.name) : undefined;
  if (named && (named.kind === "aio" || !seen?.liquid)) return named;
  if (seen?.liquid) return { ...liquidShape((seen.name ?? "").toLowerCase(), seen.name?.trim() || "Liquid cooler"), source: "estimated" };
  return genericCooler;
}

// Words that only liquid coolers' names carry: the kind itself, and the lines of the makers that sell them. Checked
// against the makers' own range names, 2026-12.
const liquidNames = [
  /\b(aio|liquid|water|hydro|radiator|pump|loop|custom loop)\b/,
  /kraken|galahad|hydroshift|nautilus|capellix|coreliquid|masterliquid|toughliquid|waterforce|ryujin|ryuo|\bfloe\b|\bnucleus\b|\bd5 ?next\b/,
  // Corsair's H-series (H60 to H170i, iCUE Link Titan), EK's (EK-AIO, EK-Nucleus, EK-Quantum), Deepcool's LS, LT, LE and LQ.
  /\bh(55|60|80|100|105|110|115|150|170)i?\b|\btitan \d{3}\b/, /\bek\b/, /\bl[stqe] ?\d{3}\b/, /\b(pure|silent) loop\b/, /\bstrix lc\b|\brog lc\b/,
];
// Words only air coolers' names carry.
const airNames = [
  /\bnh-?[a-z]\d+|\bnh [a-z]\d+/, /assassin|phantom spirit|frost (commander|spirit)|dark rock|pure rock|shadow rock|hyper \d{3}|wraith|\bfuma\b|\bmugen\b|\bkotetsu\b|\bshuriken\b|\bninja\b/,
  /\ba[kg] ?\d{3}\b/, /\bfreezer (\d{2}|[ai]\d{2}|esports)\b/, /\b(air|tower|heatsink)\b/,
];
const dualTowers = /nh-?d\d+|nh [d]\d+|peerless assassin|phantom spirit|frost commander|dark rock pro|\bak ?620\b|\bfuma\b|\bassassin\b|dual tower/;
const lowProfile = /wraith|nh-?l\d|nh [l]\d|\bl9\b|low.profile|stealth|laminar/;
// Model numbers that give a radiator's size when the name doesn't say it in mm.
const radiatorBy: [RegExp, RadiatorMm][] = [
  [/\bkraken [xz]?53\b|\bh(100|105)i?\b|\bl[stqe] ?5\d{2}\b/, 240],
  [/\bkraken [xz]?63\b|\bh(110|115)i?\b/, 280],
  [/\bkraken [xz]?73\b|\bh150i?\b|\bl[stqe] ?7\d{2}\b/, 360],
  [/\bh170i?\b/, 420],
  [/\bh(55|60|80)i?\b|\bl[stqe] ?3\d{2}\b/, 120],
];

/** A liquid cooler's shape from its name: its radiator's size where the name gives it, else 360 mm, the most common. */
function liquidShape(lower: string, model: string): Omit<CoolerShape, "source"> {
  const mm = /(?<!\d)(120|140|240|280|360|420)(?!\d)/.exec(lower)?.[1];
  const radiator = (mm ? Number(mm) : radiatorBy.find(([re]) => re.test(lower))?.[1] ?? 360) as RadiatorMm;
  return { model, kind: "aio", height: 0, fanMm: radiator % 140 === 0 && radiator % 120 !== 0 ? 140 : 120, radiator, color: "#1f2023" };
}

/**
 * A cooler's shape from its name: a model Rig draws, or the kind its name shows (liquid or air, and how big) for one
 * it doesn't. Undefined when the name doesn't say, as for a fan controller.
 */
export function coolerFromName(name: string): CoolerShape | undefined {
  const lower = name.toLowerCase().replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  const model = name.trim();
  if (!lower) return undefined;
  if (/liquid freezer (iii|3)\b/.test(lower) && /(?<!\d)360(?!\d)/.test(lower)) return { ...coolers[/rgb/.test(lower) ? "arctic-lf3-360-argb" : "arctic-lf3-360"], source: "catalog" };
  if (/nh-?d15/.test(lower)) return { ...coolers["noctua-nh-d15"], source: "catalog" };
  if (/peerless assassin 120/.test(lower)) return { ...coolers["thermalright-pa120se"], source: "catalog" };
  if (/wraith prism/.test(lower)) return { ...coolers["amd-wraith-prism"], source: "catalog" };
  if (liquidNames.some((re) => re.test(lower))) return { ...liquidShape(lower, model), ...(/liquid freezer/.test(lower) ? { look: "lf3", lit: /rgb/.test(lower) } : {}), source: "estimated" };
  if (airNames.some((re) => re.test(lower))) {
    const kind = lowProfile.test(lower) ? "low-profile" : dualTowers.test(lower) ? "dual-tower" : "tower";
    return { model, source: "estimated", kind, height: kind === "low-profile" ? 60 : kind === "dual-tower" ? 158 : 155, fanMm: /(?<!\d)140(?!\d)|nh-?d15|nh-?u14/.test(lower) ? 140 : 120, color: "#c9ccd0" };
  }
  return undefined;
}

/**
 * What the sensors show of the cooler: a liquid cooler's own controller, by the name it gives and whether it reports
 * a pump or its coolant's temperature. Undefined when no cooler reports anything, which is most PCs.
 */
export function coolerSeen(sensors: readonly { hw: string; hwName: string; name: string; type: string }[] | undefined): CoolerSeen | undefined {
  const own = (sensors ?? []).filter((s) => s.hw === "cooler");
  if (!own.length) return undefined;
  const names = [...new Set(own.map((s) => s.hwName.trim()).filter(Boolean))];
  const name = names.find((n) => coolerFromName(n)) ?? (names.length === 1 ? names[0] : undefined);
  const liquid = own.some((s) => /pump|coolant|liquid|water/i.test(s.name)) || coolerFromName(name ?? "")?.kind === "aio";
  return { ...(name ? { name } : {}), ...(liquid ? { liquid } : {}) };
}

// ---------- drives ----------

/** Where the 3D view draws one drive: an M.2 stick in a slot on the board, or a SATA drive in the case's drive bay. */
export interface DrivePlace {
  model: string;
  media: "nvme" | "ssd" | "hdd" | "unknown";
  /** The drive Windows is on, which carries the storage part's label. */
  main: boolean;
  at: { kind: "m2"; slot: BoardItem } | { kind: "bay"; size: "2.5" | "3.5"; index: number };
}

/** Typical spacing between M.2 slots down the board, mm, for boards Rig has no layout for. */
const M2_STEP = 40;

/**
 * Every drive inside the PC, where it sits: NVMe drives in the board's M.2 slots in order (a typical board gets more
 * slots below its first), hard drives as 3.5-inch drives and other SATA drives as 2.5-inch ones in the drive bay.
 * Drives on a USB cable are outside the case, so they aren't drawn.
 */
type DriveIn = { model: string; media: DrivePlace["media"]; system?: boolean; external?: boolean };

const overlaps = (a: Pick<BoardItem, "u" | "v" | "w" | "h">, b: Pick<BoardItem, "u" | "v" | "w" | "h">) =>
  a.u < b.u + b.w && b.u < a.u + a.w && a.v < b.v + b.h && b.v < a.v + a.h;

export function placeDrives<D extends DriveIn>(drives: readonly D[], board: BoardShape): (DrivePlace & { drive: D })[] {
  const inside = drives.filter((d) => !d.external);
  const main = inside.find((d) => d.system) ?? inside.find((d) => d.media === "nvme") ?? inside[0];
  const slots = board.items.filter((i) => i.kind === "m2").sort((a, b) => a.v - b.v);
  const out: (DrivePlace & { drive: D })[] = [];
  let bay = 0;
  // The drive Windows runs from takes the first slot, as boards' manuals ask.
  for (const d of main ? [main, ...inside.filter((x) => x !== main)] : inside) {
    let slot: BoardItem | undefined;
    if (d.media === "nvme") {
      slot = slots[out.filter((p) => p.at.kind === "m2").length];
      const last = slots[slots.length - 1];
      const v = last ? last.v + M2_STEP : 132;
      const extra: BoardItem = { id: `m2-extra-${slots.length + 1}`, name: `M2_${slots.length + 1}`, label: "M.2 slot", kind: "m2", u: last?.u ?? 48, v, w: 80, h: 22 };
      // A slot Rig adds goes only where the board has room: never over the graphics card slot or a heatsink.
      if (!slot && v + 22 <= board.h - 10 && !board.items.some((i) => overlaps(i, extra))) {
        slot = extra;
        slots.push(slot);
      }
    }
    // An NVMe drive past the board's slots (in an adapter card) goes in the bay, so it isn't left out.
    const at: DrivePlace["at"] = slot ? { kind: "m2", slot } : { kind: "bay", size: d.media === "hdd" ? "3.5" : "2.5", index: bay++ };
    out.push({ model: d.model, media: d.media, main: d === main, at, drive: d });
  }
  return out;
}

/**
 * A typical board with as many M.2 slots as Windows sees NVMe drives: Rig draws a board it has no layout for with one,
 * and most boards have two or more, so a second drive gets a slot of its own instead of going missing. A board Rig
 * has the layout of is left as it is.
 */
export function withDriveSlots(board: BoardShape, drives: readonly DriveIn[]): BoardShape {
  if (board.source !== "generic" && board.source !== "estimated") return board;
  const ids = new Set(board.items.map((i) => i.id));
  const extra = placeDrives(drives, board).flatMap((p) => (p.at.kind === "m2" && !ids.has(p.at.slot.id) ? [p.at.slot] : []));
  return extra.length ? { ...board, items: [...board.items, ...extra] } : board;
}

