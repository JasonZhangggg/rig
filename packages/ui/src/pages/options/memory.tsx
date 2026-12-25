import type { ComponentType } from "react";
import type { SheetProps } from "../../components/sheet";
import type { Option } from "./pick";
import { MemoryLive } from "./memory-live";
import { MemoryBoxes } from "./memory-boxes";
import { MemoryCompare } from "./memory-compare";

export const memoryOptions: Record<Option, ComponentType<SheetProps>> = { a: MemoryLive, b: MemoryBoxes, c: MemoryCompare };
