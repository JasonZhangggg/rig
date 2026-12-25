// The facts no part reports itself: published figures for the model (partData.ts), and the ones Rig works out from
// others. One function per field, by its id, each part's in a file of its own.

import type { FactFrom, FactValue, NoValue, UnitFacts } from "./model";
import { gpuDerived } from "./derive/gpu";
import { cpuDerived } from "./derive/cpu";
import { ramDerived } from "./derive/ram";
import { boardDerived } from "./derive/motherboard";
import { driveDerived } from "./derive/ssd";
import { otherDerived } from "./derive/other";

export type Derive = Record<string, (u: UnitFacts, from: Exclude<FactFrom, "pc">) => FactValue | NoValue | undefined>;

const all: Derive = { ...gpuDerived, ...cpuDerived, ...ramDerived, ...boardDerived, ...driveDerived, ...otherDerived };

export const derived = (id: string, unit: UnitFacts, from: Exclude<FactFrom, "pc">) => all[id]?.(unit, from);
export const canDerive = (id: string) => id in all;
