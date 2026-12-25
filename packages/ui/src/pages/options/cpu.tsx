import type { ComponentType } from "react";
import type { SheetProps } from "../../components/sheet";
import type { Option } from "./pick";
import { CpuLive } from "./cpu-a";
import { CpuBoxes } from "./cpu-b";
import { CpuCompare } from "./cpu-c";

export const cpuOptions: Record<Option, ComponentType<SheetProps>> = { a: CpuLive, b: CpuBoxes, c: CpuCompare };
