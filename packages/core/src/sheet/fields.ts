// Each part's table of facts. The JSON is shared with the helper, which embeds the same files.
import gpu from "./fields/gpu.json";
import cpu from "./fields/cpu.json";
import ram from "./fields/ram.json";
import motherboard from "./fields/motherboard.json";
import ssd from "./fields/ssd.json";
import display from "./fields/display.json";
import battery from "./fields/battery.json";
import network from "./fields/network.json";
import audio from "./fields/audio.json";
import psu from "./fields/psu.json";
import fans from "./fields/fans.json";
import windows from "./fields/windows.json";
import type { PartFields, SheetPart } from "./model";

export const partFields = { gpu, cpu, ram, motherboard, ssd, display, battery, network, audio, psu, fans, windows } as unknown as Record<SheetPart, PartFields>;
export const sheetParts = Object.keys(partFields) as SheetPart[];
export const fieldsOf = (part: SheetPart): PartFields => partFields[part] ?? { part, groups: [] };
