// One change being tried: back up, set it, test it, then keep it or go back. Most need a restart in the middle, so the
// app keeps this on the PC and finds the person's place again after it. What was typed is kept with it: once a setting
// took, Rig's advice about it is gone, and the way back must not go with it.
import { near } from "./tries";
import { mhzDigits } from "../units";
import { lastMemoryTest } from "../memoryTest";
import { rebarAdvice } from "../sheet/rebar";
import { factOf, limitOf, unitsOf } from "../sheet/sheet";
import type { PC } from "../model";
import type { SheetPart, UnitFacts } from "../sheet/model";
import type { PCEvent } from "../recordings";
import { isChange, type Advice, type AdviceChange } from "./model";
import { isAt, settingSteps, typedFor, type ToolAt, type Typed } from "./tools";

export type RunStep = "back" | "set" | "test" | "keep";
export interface TuneRun {
  key: string;
  /** The advice as it was. Without its drawing, which the page makes again. */
  advice: Omit<AdviceChange, "tool">;
  typed: Typed[];
  steps: string[];
  at?: ToolAt;
  step: RunStep;
  /** When it got to this step. */
  since: number;
  began: number;
  /** The parts it was worked out for (partsFor). */
  on?: string[];
  /** It didn't work out: the last step is the way back. */
  failed?: true;
  kept?: number;
}

/** The same advice on the same unit, on every read. */
export const keyOf = (a: Pick<Advice, "id" | "unit">) => (a.unit ? `${a.id} ${a.unit}` : a.id);
/** Only what can end up in a saved file asks for a backup first. */
export const runSteps = (a: Pick<AdviceChange, "risk">): RunStep[] => (a.risk === "files" ? ["back", "set", "test", "keep"] : ["set", "test", "keep"]);
/** Set in the PC's own setup screen, before Windows starts. */
export const inBios = (a: Pick<AdviceChange, "id" | "set" | "steps" | "part">) => /^(cpu\.(clock|curve|pbo|power|cap)|mem\.(cr|sync))$/.test(a.id) || a.set.some((s) => /^BIOS setup| > |^(CPU Cooler Tuning)$/.test(s.where ?? "")) || a.steps.some((s) => /BIOS setup|^Set tRC /.test(s)) || /^(CSM|Above 4G Decoding|Re-Size BAR)$/.test(a.set[0].what);

/**
 * The parts a change was worked out for, by name: memory settings go with the sticks, the processor and the board, a card's
 * with the card. A setting tried on one is wrong on another, even in the same slot. "" is what can't be told now.
 */
export function partsFor(a: Pick<Advice, "part" | "unit">, units: readonly UnitFacts[] | undefined): string[] {
  const name = (part: SheetPart) => unitsOf(units, part)[0]?.name ?? "", sticks = unitsOf(units, "ram").filter((u) => u.kind === "stick").map((u) => factOf(u, "ram.part") ?? u.name);
  if (a.part === "ram") return [name("cpu"), name("motherboard"), sticks.map(String).sort().join(", ")];
  if (a.part === "cpu" || a.part === "motherboard" || a.part === "fans") return [name("cpu"), name("motherboard")];
  return a.unit ? [unitsOf(units, a.part).find((u) => u.id === a.unit)?.name ?? (unitsOf(units, a.part).length ? "gone" : "")] : [];
}
/** Whether a run is still about the parts in this PC. One of a part that was swapped is neither shown nor offered to go on with. */
export function stillOn(r: TuneRun, units: readonly UnitFacts[] | undefined): boolean {
  const now = partsFor(r.advice, units);
  return !r.on || r.on.every((was, i) => !was || !now[i] || was === now[i]);
}
/** A change that was kept and isn't in any more, as after a BIOS update: Rig reads the old value, or the memory's profile is off under its timings. */
export function undone(r: TuneRun, advice: readonly Advice[]): boolean {
  if (!r.kept) return false;
  const off = (id: string) => advice.some((a) => a.id === id && a.state === "try" && a.id !== r.advice.id);
  if (r.advice.part === "ram" && off("mem.profile")) return true;
  return /^(mem\.profile|bios\.rebar|cpu\.(boost|smt|shift|cap|defaults))$/.test(r.key) && advice.some((a) => keyOf(a) === r.key && isChange(a) && a.set[0].now === r.advice.set[0].now);
}

export function startRun(a: AdviceChange, at: ToolAt | undefined, now: number, units?: readonly UnitFacts[]): TuneRun {
  const { tool: _, ...advice } = a;
  return { key: keyOf(a), advice, typed: typedFor(a, at), steps: settingSteps(a, at), ...(at ? { at } : {}), ...(units ? { on: partsFor(a, units) } : {}), step: runSteps(a)[0], since: now, began: now };
}
/** The values on the page moved before they were typed anywhere: the run goes by the new ones. */
export const retyped = (r: TuneRun, a: AdviceChange, at: ToolAt | undefined): TuneRun => (r.step === "back" || r.step === "set" ? { ...r, typed: typedFor(a, at), steps: settingSteps(a, at), ...(at ? { at } : {}) } : r);
export function nextStep(r: TuneRun, now: number): TuneRun {
  const all = runSteps(r.advice), i = all.indexOf(r.step);
  return i === all.length - 1 ? { ...r, kept: now, since: now } : { ...r, step: all[i + 1], since: now };
}
/** Kept, and a further step is worth a try: back to typing, with the way back as it was. */
export const again = (r: TuneRun, now: number): TuneRun => { const { kept: _, ...rest } = r; return { ...rest, step: "set", since: now, began: now }; };
export const wentWrong = (r: TuneRun, now: number): TuneRun => { const { kept: _, ...rest } = r; return { ...rest, step: "keep", failed: true, since: now }; };

/** "Step 2 of 4", "Kept", or "Go back". */
export function runWords(r: TuneRun): string {
  const all = runSteps(r.advice);
  return r.kept ? "Kept" : r.failed ? "Go back" : `Step ${all.indexOf(r.step) + 1} of ${all.length}`;
}

/** What Rig reads of it on the PC. took: undefined when it can't see the setting itself, only that the PC restarted since. */
export interface ReadBack { took?: boolean; say: string }
export function readBack(r: TuneRun, pc: Pick<PC, "units">, bootedAt?: number | null): ReadBack | null {
  if (r.kept || r.failed || r.step === "back") return null;
  const restarted = bootedAt != null && bootedAt > r.began, line = (what: string) => r.typed.find((t) => t.what === what && t.on);
  // Looked at even when only the timings changed: a board that didn't like them starts at its plain speed.
  const speed = r.typed.find((t) => t.what === "Memory speed"), watts = line("In watts");
  if (speed) {
    const want = Number(/(\d{4,5})(?: MT\/s)?$/.exec(speed.to)?.[1]), now = factOf(unitsOf(pc.units, "ram").find((u) => u.kind !== "stick"), "ram.speed");
    if (want && typeof now === "number") {
      if (near(now, want)) { if (speed.on) return { took: true, say: `Memory runs at ${mhzDigits(now)}. It took.` }; }
      else if (restarted) return { took: false, say: speed.on ? `Memory still runs at ${mhzDigits(now)}.` : `Memory fell back to ${mhzDigits(now)}. It didn't take.` };
    }
  } else if (watts) {
    const want = parseInt(watts.to, 10), now = limitOf(unitsOf(pc.units, "gpu").find((u) => u.id === r.advice.unit), "gpu.limit.power");
    if (typeof now === "number" && Math.abs(now - want) <= 2) return { took: true, say: `Power limit reads ${Math.round(now)} W. It took.` };
  } else if (r.advice.id === "bios.rebar") {
    const card = unitsOf(pc.units, "gpu")[0], state = card && rebarAdvice(card).state;
    if (state === "on") return { took: true, say: "Resizable BAR is on. It took." };
    if (state === "off" && restarted) return { took: false, say: "Resizable BAR is still off." };
  }
  return restarted && inBios(r.advice) ? { say: "It started. Test it now." } : null;
}

/** What Windows' own memory test found since the change was set. */
export function testedSince(r: TuneRun, events: readonly PCEvent[] | undefined): ReadBack | null {
  if (r.step !== "test" || r.advice.risk !== "files") return null;
  const last = lastMemoryTest(events);
  if (!last || last.t < r.since) return null;
  return last.verdict === "failed" ? { took: false, say: "Windows' memory test found errors." } : last.verdict === "passed" ? { took: true, say: "Windows' memory test found nothing." } : null;
}

/** A run read back from where it was kept: anything not of this shape is left out. */
export function cleanRuns(raw: unknown): TuneRun[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((r: Partial<TuneRun> | null): r is TuneRun => !!r && typeof r.key === "string" && !!r.advice && typeof r.advice.title === "string" && Array.isArray(r.advice.set) && r.advice.set.length > 0 && Array.isArray(r.advice.steps) && Array.isArray(r.advice.undo) && Array.isArray(r.advice.test) && Array.isArray(r.advice.basis)
    && Array.isArray(r.typed) && Array.isArray(r.steps) && typeof r.since === "number" && typeof r.began === "number" && ["back", "set", "test", "keep"].includes(r.step ?? "")).slice(0, 30).map(({ at, on, ...r }) => ({ ...r, ...(isAt(at) ? { at } : {}), ...(Array.isArray(on) && on.every((x) => typeof x === "string") ? { on } : {}) }));
}
