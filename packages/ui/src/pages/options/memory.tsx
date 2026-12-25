import type { ComponentType } from "react";
import type { SheetProps } from "../../components/sheet";
import type { Option } from "./pick";
import { MemorySheet } from "../memory/MemorySheet";

export const memoryOptions: Record<Option, ComponentType<SheetProps>> = { a: MemorySheet, b: MemorySheet, c: MemorySheet };
