import type { ComponentType } from "react";
import type { SheetProps } from "../../components/sheet";
import type { Option } from "./pick";
import { GpuSheet } from "../gpu/GpuSheet";

export const gpuOptions: Record<Option, ComponentType<SheetProps>> = { a: GpuSheet, b: GpuSheet, c: GpuSheet };
