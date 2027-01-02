import { stepsTitle, type Step } from "../change";
import { RECIPES, recipeCommand, recipeSetting, type RecipeStep } from "../shorthand";

let recipes: Map<string, RecipeStep> | undefined;
/** Rig's own recipe for a command, found by the script it ran: a command is kept without the recipe it came from. */
function recipeRun(run: string): RecipeStep | undefined {
  recipes ??= new Map(RECIPES.flatMap((r) => {
    const params = Object.entries(r.params), [name, p] = params[0] ?? [];
    const steps: RecipeStep[] = !params.length ? [{ kind: "recipe", id: r.id, params: {} }] : params.length === 1 && "values" in p! ? p.values.map((v) => ({ kind: "recipe", id: r.id, params: { [name!]: v } })) : [];
    return steps.flatMap((s) => { const c = recipeCommand(s); return typeof c === "string" ? [] : [[c.run, s] as const]; });
  }));
  return recipes.get(run);
}

/** A change in Rig's own words. Its title and a command's sentence were written by an earlier answer, so neither is used. */
export function changeTitle(steps: readonly Step[]): string {
  if (!steps.length) return "A change Rig made";
  if (steps.length !== 1) return `Made ${steps.length} changes`;
  const [s] = steps;
  if (s.kind !== "command") return stepsTitle([s]);
  const step = recipeRun(s.cmd.run), set = step && recipeSetting(step);
  if (set) return set.turn ? `Turned ${set.name} ${set.turn}` : `Changed ${set.name}`;
  return step ? `Changed ${RECIPES.find((r) => r.id === step.id)!.title}` : "Ran a command";
}
