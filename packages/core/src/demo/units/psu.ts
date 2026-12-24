// The demo towers' power supplies as the helper answers it: none has a data cable, as most don't. Laptops have none.
import type { NoValue, UnitFacts } from "../../sheet";
import { demoUnit, type DemoPc } from "./fill";

const UNSEEN: NoValue = { why: "unsupported", say: "Windows can't see a power supply without a USB cable to the board. Its label has the model" };
export const psuUnits = (pc: DemoPc): UnitFacts[] =>
  pc === "atlas" || pc === "forge" ? [{ ...demoUnit("psu", "psu", "Power supply", { link: "No, as most don't" }, [[UNSEEN, "model reports"]]), kind: "supply" }] : [];
