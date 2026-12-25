import type { ComponentType } from "react";
import type { Option } from "./pick";
import type { StorageProps } from "./storage-parts";
import { StorageLive } from "./storage-live";
import { StorageBoxes } from "./storage-boxes";
import { StorageCompare } from "./storage-compare";

export const storageOptions: Record<Option, ComponentType<StorageProps>> = { a: StorageLive, b: StorageBoxes, c: StorageCompare };
