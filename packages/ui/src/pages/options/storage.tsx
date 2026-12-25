import type { ComponentType, ReactNode } from "react";
import type { Part } from "@rig/core";
import type { Option } from "./pick";
import { Storage } from "../drives/Storage";

type Props = { part: Part; facts?: ReactNode };
export const storageOptions: Record<Option, ComponentType<Props>> = { a: Storage, b: Storage, c: Storage };
