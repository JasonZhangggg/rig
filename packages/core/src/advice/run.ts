// One change being tried: back up, set it, test it, then keep it or go back. Most need a restart in the middle, so the
// app keeps this on the PC and finds the person's place again after it. What was typed is kept with it: once a setting
// took, Rig's advice about it is gone, and the way back must not go with it.
import { near } from "./tries";
import { lastMemoryTest } from "../memoryTest";
import { rebarAdvice } from "../sheet/rebar";
import { factOf, unitsOf } from "../sheet/sheet";
import type { PC } from "../model";
import type { PCEvent } from "../recordings";
import type { Advice, AdviceChange } from "./model";
import { settingSteps, typedFor, type ToolAt, type Typed } from "./tools";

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
  /** It didn't work out: the last step is the way back. */
  failed?: true;
  kept?: number;
}

/** The same advice on the same unit, on every read. */
export const keyOf = (a: Pick<Advice, "id" | "unit">) => (a.unit ? `${a.id} ${a.unit}` : a.id);
/** Only what can end up in a saved file asks for a backup first. */
export const runSteps = (a: Pick<AdviceChange, "risk">): RunStep[] => (a.risk === "files" ? ["back", "set", "test", "keep"] : ["set", "test", "keep"]);
/** Set in the PC's own setup screen, before Windows starts. */
export const inBios = (a: Pick<AdviceChange, "set" | "steps" | "part">) => a.set.some((s) => /^BIOS setup| > |^(CPU Cooler Tuning)$/.test(s.where ?? "")) || a.steps.some((s) => /BIOS setup|^Set tRC /.test(s)) || /^(CSM|Above 4G Decoding|Re-Size BAR)$/.test(a.set[0].what);

export function startRun(a: AdviceChange, at: ToolAt | undefined, now: number): TuneRun {
  const { tool: _, ...advice } = a;
  return { key: keyOf(a), advice, typed: typedFor(a, at), steps: settingSteps(a, at), ...(at ? { at } : {}), step: runSteps(a)[0], since: now, began: now };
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
  const restarted = bootedAt != null && bootedAt > r.began, line = (what: string) => r.typed.find((t) => t.what === what && t.on), num = (n: number) => n.toLocaleString("en-US");
  const speed = line("Memory speed"), watts = line("In watts");
  if (speed) {
    const want = Number(/(\d{4,5})(?: MT\/s)?$/.exec(speed.to)?.[1]), now = factOf(unitsOf(pc.units, "ram").find((u) => u.kind !== "stick"), "ram.speed");
    if (want && typeof now === "number") {
      if (near(now, want)) return { took: true, say: `Memory runs at ${num(now)}. It took.` };
      if (restarted) return { took: false, say: `Memory still runs at ${num(now)}.` };
    }
  } else if (watts) {
    const want = parseInt(watts.to, 10), now = factOf(unitsOf(pc.units, "gpu").find((u) => u.id === r.advice.unit), "gpu.limit.power");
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
  return raw.filter((r: Partial<TuneRun> | null): r is TuneRun => !!r && typeof r.key === "string" && !!r.advice && typeof r.advice.title === "string" && Array.isArray(r.advice.set) && Array.isArray(r.advice.undo) && Array.isArray(r.advice.test) && Array.isArray(r.advice.basis)
    && Array.isArray(r.typed) && Array.isArray(r.steps) && typeof r.since === "number" && typeof r.began === "number" && ["back", "set", "test", "keep"].includes(r.step ?? "")).slice(0, 30);
}
