// When Rig gives no tuning at all: a PC that already fails has to be put right first, and one that isn't real, or isn't
// the person's to set, has nothing to tune.
import { firmwareMakerOf } from "../firmware";
import { lastMemoryTest, memoryCrashes } from "../memoryTest";
import { factsOf, type Facts } from "./facts";
import type { AdviceInput } from "./model";

/** unstable: memory crashes this month, or a failed memory test. worn: Intel's Vmin fix is missing. */
export type Shut = "vm" | "laptop" | "maker" | "unstable" | "worn";

export const isVm = (l: Facts) => /^yes/i.test(l.text("windows.vm") ?? "");

export interface Unstable { crashes: number; failed: boolean }
/** What says the memory can't be trusted now. A test that passed after a crash doesn't clear it. */
export function unstable(l: Facts): Unstable | null {
  const { events, now } = l.input, crashes = memoryCrashes(events, now).length, failed = lastMemoryTest(events)?.verdict === "failed";
  return crashes || failed ? { crashes, failed } : null;
}

/** Why nothing that can make this PC unstable may be suggested, or null when it may. */
export function shut(l: Facts): Shut | null {
  if (isVm(l)) return "vm";
  if (l.input.pc.kind === "laptop") return "laptop";
  // Dell, HP, Lenovo and the like: their BIOS setup has no memory timings or clocks to set.
  if (firmwareMakerOf(l.text("motherboard.maker")) || firmwareMakerOf(l.text("motherboard.system"))) return "maker";
  if (unstable(l)) return "unstable";
  if (l.text("cpu.vminFix")?.startsWith("Missing")) return "worn";
  return null;
}
export const mayTune = (l: Facts) => shut(l) === null;
export const tuningShut = (input: AdviceInput): Shut | null => shut(factsOf(input));

/** Why there's no tuning on the page, in a line. */
export const SHUT_WORDS: Record<Shut, string> = {
  vm: "A virtual machine has nothing to tune.",
  laptop: "The laptop's maker sets most of this.",
  maker: "This PC's maker sets most of this.",
  unstable: "No tuning until the memory is clean.",
  worn: "No tuning until the BIOS is updated.",
};
