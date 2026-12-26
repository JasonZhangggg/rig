// The facts no part reports itself: published figures for the model (partData.ts), and the ones Rig works out from
// others. One function per field, by its id, each part's in a file of its own.

import type { FactValue, NoValue, UnitFacts } from "./model";
import { gpuDerived } from "./derive/gpu";
import { cpuDerived } from "./derive/cpu";
import { ramDerived } from "./derive/ram";
import { boardDerived } from "./derive/motherboard";
import { driveDerived } from "./derive/ssd";
import { otherDerived } from "./derive/other";

export type Derive = Record<string, (u: UnitFacts) => FactValue | NoValue | undefined>;

const all: Derive = { ...gpuDerived, ...cpuDerived, ...ramDerived, ...boardDerived, ...driveDerived, ...otherDerived };

export const derived = (id: string, unit: UnitFacts) => all[id]?.(unit);
export const canDerive = (id: string) => id in all;
