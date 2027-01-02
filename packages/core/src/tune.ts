// The Tune page: every tool that makes the PC faster or quieter, and what each change kept from them gained. Tune
// hosts tools that live elsewhere (the startup apps list, the background-apps set, Free up space, the power plan) and
// measures with measure.ts; it makes no change itself, so each row opens that tool's own review.

import { durationWords } from "./boot";
import type { Change } from "./client";
import { spaceText } from "./space";
import { machineWord } from "./machineWord";
import { measurable, type Measure, type MeasureLine } from "./measure";
import type { DriveMap, PC, PCSettings } from "./model";
import { recipeCommand, recipeOf, setSteps, withoutOldGuard, type RecipeStep } from "./shorthand";
import { suggestedOff } from "./startup";
import { settingLocked } from "./windowsSettings";

/** A change kept from a tool that lightens the PC, with what it gained in a few words. */
export interface KeptTune { change: Change; measure?: Measure; gained: string; verdict: "lighter" | "same" | "heavier" | "mixed" | "waiting" }

export type TuneTool = "startupApps" | "backgroundApps" | "freeSpace";

/** A tool worth trying on this PC, and what Rig sees there now. `steps`: the background-apps set's steps not made yet. */
export interface TryTune { tool: TuneTool; title: string; meta: string; steps?: RecipeStep[] }

export interface PowerPlanRow { guid: string; name: string; active: boolean; hint?: string }

export interface TuneRows { kept: KeptTune[]; trying: TryTune[]; plans: PowerPlanRow[] }

export interface TuneInput {
  pc: { kind: PC["kind"]; settings?: Partial<Pick<PCSettings, "startup" | "powerPlans" | "managed">>; drives?: readonly Pick<DriveMap, "system" | "freeGb" | "sizeGb">[] };
  changes: readonly Change[];
  /** How much memory the PC has (memoryGbOf), to say a saving in MB or GB rather than as a share. */
  memoryGb?: number;
  /** Each applied change's before-and-after, by change id, from measureChange. Missing until the history is read. */
  measures?: ReadonlyMap<string, Measure>;
}

/** The set from the lighten-windows recipes that stops apps running in the background. */
const BACKGROUND_SET = "backgroundApps";

/** Free space below this share of the drive is worth clearing, as health.ts warns from. */
const LOW_FREE = 0.15;

/** How much memory the PC has, from its memory part's total. */
export function memoryGbOf(pc: Pick<PC, "parts">): number | undefined {
  const total = pc.parts?.ram?.specs.find(([k]) => k === "Total")?.[1];
  const gb = total ? Number.parseFloat(total) : NaN;
  return Number.isFinite(gb) && gb > 0 ? gb : undefined;
}

const memoryText = (points: number, gb: number | undefined) => {
  if (gb == null) return `${Math.round(points)}% of the memory`;
  const mb = (points / 100) * gb * 1024;
  return mb >= 1000 ? `${(Math.round(mb / 102.4) / 10).toLocaleString("en-US")} GB of memory` : `${Math.max(10, Math.round(mb / 10) * 10)} MB of memory`;
};

function gainPhrase(l: MeasureLine, gb: number | undefined): string {
  const d = Math.abs(l.after - l.before), less = l.change === "less";
  if (l.key === "memory") return less ? `saved about ${memoryText(d, gb)}` : `uses about ${memoryText(d, gb)} more`;
  if (l.key === "cpu") return `the processor works about ${Math.round(d)}% ${less ? "less" : "more"} in the background`;
  return `starts about ${durationWords(d)} ${less ? "faster" : "slower"}`;
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What a kept change gained, in a few words for its row. The full sentence stays with the change's details. */
export function gainedText(m: Measure | undefined, gb?: number): Pick<KeptTune, "gained" | "verdict"> {
  if (!m) return { gained: "Rig compares the week before with the time since.", verdict: "waiting" };
  if (m.status !== "done") return { gained: m.text, verdict: "waiting" };
  if (m.verdict === "same") return { gained: "No clear difference yet.", verdict: "same" };
  const moved = m.lines.filter((l) => l.change !== "same");
  const text = sentence(moved.map((l) => gainPhrase(l, gb)).join(", "));
  return { gained: m.verdict === "heavier" ? `${text}. Undo puts it back.` : `${text}.`, verdict: m.verdict };
}

const ranStep = (c: Change, step: RecipeStep) => {
  const cmd = recipeCommand(step);
  return typeof cmd !== "string" && c.applied.some((a) => a.step.kind === "command" && withoutOldGuard(a.step.cmd.run) === cmd.run);
};

const PLAN_HINT: Record<string, (word: string) => string> = {
  balanced: () => "Fast when you need it, quiet when you don't.",
  "high performance": (word) => `Keeps the processor fast all the time. The ${word} runs warmer and a little louder.`,
  "ultimate performance": (word) => `Like High performance, with every power saving off. The ${word} runs warmer and louder.`,
  "power saver": (word) => `Holds the processor back. Quieter and cooler, and the ${word} feels slower.`,
};

/** What the Tune page lists for this PC: kept changes with what each gained, tools worth trying, and its power plans. */
export function tuneRows({ pc, changes, measures, memoryGb: gb }: TuneInput): TuneRows {
  const word = machineWord(pc.kind);
  const applied = changes.filter((c) => c.status === "applied");
  const kept = applied.filter(measurable).sort((a, b) => b.at.localeCompare(a.at))
    .map((change) => ({ change, measure: measures?.get(change.id), ...gainedText(measures?.get(change.id), gb) }));

  const trying: TryTune[] = [];
  const apps = pc.settings?.startup;
  if (apps?.length) {
    const on = apps.filter((a) => a.enabled).length, off = suggestedOff(apps).length;
    trying.push({ tool: "startupApps", title: "Startup apps", meta: `${on} of ${apps.length} on${off ? `. Rig suggests turning ${off} off` : ""}` });
  }
  const left = setSteps(BACKGROUND_SET).filter((s) => !settingLocked(s.id, { kind: pc.kind, managed: pc.settings?.managed }) && !applied.some((c) => ranStep(c, s)));
  if (left.length) {
    const names = left.map((s) => recipeOf(s.id)!.title);
    trying.push({ tool: "backgroundApps", title: "Stop background apps", meta: `${names.join(", ")}. Frees memory and processor time.`, steps: left });
  }
  const sys = pc.drives?.find((d) => d.system && d.freeGb != null);
  if (sys && sys.freeGb! < sys.sizeGb * LOW_FREE) {
    trying.push({ tool: "freeSpace", title: "Free up space", meta: `${spaceText(sys.freeGb!)} free of ${spaceText(sys.sizeGb)}. Windows slows down when the drive is nearly full` });
  }

  const plans = (pc.settings?.powerPlans ?? []).map((p) => {
    const hint = PLAN_HINT[p.name.trim().toLowerCase()]?.(word);
    return { guid: p.guid, name: p.name, active: p.active, ...(hint ? { hint } : {}) };
  });
  return { kept, trying, plans };
}
