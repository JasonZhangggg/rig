import type { ComponentType } from "react";
import type { SheetProps } from "../../components/sheet";
import type { Option } from "./pick";
import { CpuSheet } from "../cpu/CpuSheet";

export const cpuOptions: Record<Option, ComponentType<SheetProps>> = { a: CpuSheet, b: CpuSheet, c: CpuSheet };
