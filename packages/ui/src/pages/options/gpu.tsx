import type { ComponentType } from "react";
import type { SheetProps } from "../../components/sheet";
import type { Option } from "./pick";
import { GpuLive } from "./gpu-a";
import { GpuBoxes } from "./gpu-b";
import { GpuCompare } from "./gpu-c";

export const gpuOptions: Record<Option, ComponentType<SheetProps>> = { a: GpuLive, b: GpuBoxes, c: GpuCompare };
