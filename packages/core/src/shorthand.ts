// Shorthands for the two changes asked for most: one registry value, and how a
// service starts. Each builds an ordinary command step, so it is checked, run,
// snapshotted and undone exactly like a command the model wrote. There is no
// undo script: the helper's snapshot of the registry key or the service puts
// it back.

import type { Command, Touch } from "./change";
import recipesJson from "./rules/recipes.json";
import { policyCommand } from "./shorthands/policy";
import { ownWords, plain, quote } from "./shorthands/text";
import { hibernateCommand } from "./shorthands/hibernate";
import { REPAIRS, type RepairId } from "./shorthands/repair";

export * from "./shorthands/firewall";
export * from "./shorthands/policy";
export * from "./shorthands/device";
export * from "./shorthands/task";
export * from "./shorthands/driver";
export * from "./shorthands/app";
export * from "./shorthands/repair";

export type RegistryType = "dword" | "qword" | "string" | "expandString" | "multiString";
/** How a service starts. `automaticDelayed` is automatic, a little after Windows has started. */
export type ServiceStart = "automatic" | "automaticDelayed" | "manual" | "disabled";

/** One registry value. `value` is a whole number for dword and qword (qword may also be a decimal string), text for string and expandString, a list of text for multiString. `name` "" is the key's default value. `does` is the model's sentence for the card, in place of Rig's. */
export interface RegistryShorthand { key: string; name: string; type: RegistryType; value: number | string | string[]; does?: string }
export interface ServiceShorthand { name: string; startType: ServiceStart; does?: string }

const PS_TYPES: Record<RegistryType, string> = { dword: "DWord", qword: "QWord", string: "String", expandString: "ExpandString", multiString: "MultiString" };
const PS_STARTS: Record<Exclude<ServiceStart, "automaticDelayed">, string> = { automatic: "Automatic", manual: "Manual", disabled: "Disabled" };
const START_WORDS: Record<ServiceStart, string> = { automatic: "start with Windows", automaticDelayed: "start a little after Windows", manual: "start only when needed", disabled: "never start (disabled)" };

const MAX_TEXT = 32_767;
const DWORD_MAX = 0xffffffffn;
const QWORD_MAX = 0xffffffffffffffffn;

/** HKCU\... or HKLM\..., or why the key can't be used. */
function keyOf(raw: unknown): { hive: "HKCU" | "HKLM"; rest: string } | string {
  const bad = "key must be a registry key starting HKCU\\ or HKLM\\, in plain letters, with no wildcards";
  if (typeof raw !== "string" || raw.length > 1024 || !plain(raw) || /[*?[\]]/.test(raw) || raw.includes("\\\\")) return bad;
  const m = /^(?:registry::)?(hkey_current_user|hkcu|hkey_local_machine|hklm)(?::\\|\\)(.+)$/i.exec(raw.trim());
  if (!m) return bad;
  const rest = m[2].replace(/\\+$/, "");
  if (!rest || rest.split("\\").some((p) => !p.trim() || p === "." || p === ".." || p.length > 255)) return bad;
  return { hive: /^(hkey_current_user|hkcu)$/i.test(m[1]) ? "HKCU" : "HKLM", rest };
}

/** The number as PowerShell 5.1 should read it: decimal while it fits a signed number of that size, else hex, which it reads as the same bits. */
function numberText(type: "dword" | "qword", v: unknown): string | null {
  let n: bigint;
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) n = BigInt(v);
  else if (type === "qword" && typeof v === "string" && /^\d{1,20}$/.test(v)) n = BigInt(v);
  else return null;
  const max = type === "dword" ? DWORD_MAX : QWORD_MAX, signed = type === "dword" ? 0x7fffffffn : 0x7fffffffffffffffn;
  if (n > max) return null;
  return n <= signed ? n.toString() : `0x${n.toString(16).toUpperCase().padStart(type === "dword" ? 8 : 16, "0")}`;
}

const textOk = (s: unknown): s is string => typeof s === "string" && s.length <= MAX_TEXT && plain(s);

/** The value as PowerShell text, or why it can't be used. */
function valueText(type: unknown, v: unknown): string | { error: string } {
  switch (type) {
    case "dword": return numberText("dword", v) ?? { error: "a dword value must be a whole number from 0 to 4294967295" };
    case "qword": return numberText("qword", v) ?? { error: "a qword value must be a whole number from 0 to 18446744073709551615" };
    case "string": case "expandString": return textOk(v) ? quote(v) : { error: "a string value must be text in plain letters, with no line breaks" };
    case "multiString":
      return Array.isArray(v) && v.length > 0 && v.length <= 1000 && v.every((x) => textOk(x) && x.length > 0) && v.join("").length <= MAX_TEXT
        ? `@(${v.map(quote).join(", ")})`
        : { error: "a multiString value must be a list of text in plain letters, with no empty lines" };
    default: return { error: "type must be dword, qword, string, expandString or multiString" };
  }
}

function shown(type: RegistryType, v: RegistryShorthand["value"]): string {
  const text = Array.isArray(v) ? v.join(", ") : String(v);
  return type === "dword" || type === "qword" ? text : `"${text.length > 60 ? `${text.slice(0, 59)}…` : text}"`;
}

/** A command that sets one registry value, making its key if it isn't there. Checked like any command; refused here only when it can't be written safely. */
export function registryCommand(raw: unknown): Command | string {
  const r = (raw ?? {}) as Partial<RegistryShorthand>;
  const key = keyOf(r.key);
  if (typeof key === "string") return key;
  if (typeof r.name !== "string" || r.name.length > 255 || !plain(r.name) || /[*?[\]]/.test(r.name)) return "name must be the value's name in plain letters with no wildcards, or \"\" for the key's default value";
  const value = valueText(r.type, r.value);
  if (typeof value !== "string") return value.error;
  const type = r.type as RegistryType;
  const at = quote(`${key.hive}:\\${key.rest}`), name = quote(r.name || "(default)");
  const run = [
    `if (-not (Test-Path -LiteralPath ${at})) { New-Item -Path ${at} -Force | Out-Null }`,
    `Set-ItemProperty -LiteralPath ${at} -Name ${name} -Type ${PS_TYPES[type]} -Value ${value}`,
  ].join("\n");
  const touch: Touch = { kind: "registry", key: `${key.hive}\\${key.rest}`, value: r.name };
  return {
    does: ownWords(r.does) ?? `Sets ${r.name ? r.name : "the default value"} in ${key.hive}\\${key.rest} to ${shown(type, r.value!)}.`,
    read: `Get-ItemPropertyValue -LiteralPath ${at} -Name ${name}`,
    run,
    touches: [touch],
  };
}

/** A command that changes how a service starts. It doesn't start or stop it. */
export function serviceCommand(raw: unknown): Command | string {
  const s = (raw ?? {}) as Partial<ServiceShorthand>;
  if (typeof s.name !== "string" || !/^[A-Za-z0-9_.$-]{1,256}$/.test(s.name)) return "name must be the service's name (like Spooler), not its display name";
  const start = s.startType;
  if (start !== "automatic" && start !== "automaticDelayed" && start !== "manual" && start !== "disabled") return "startType must be automatic, automaticDelayed, manual or disabled";
  // Windows PowerShell's Set-Service can't make a service wait after startup; sc.exe can.
  const run = start === "automaticDelayed" ? `sc.exe config ${quote(s.name)} start= delayed-auto` : `Set-Service -Name ${quote(s.name)} -StartupType ${PS_STARTS[start]}`;
  return {
    does: ownWords(s.does) ?? `Makes the ${s.name} service ${START_WORDS[start]}. It doesn't start or stop it now.`,
    read: `Get-Service -Name ${quote(s.name)} | Select-Object -Property Name, DisplayName, Status, StartType`,
    run,
    touches: [{ kind: "service", name: s.name }],
  };
}

// Rig's recipes: common requests as a typed step, { kind: "recipe", id, params }. Each one compiles to the shorthands
// above from Rig's own table, so the model only picks a recipe and a value from its list.

/** When a recipe's change is seen: at once, once the person signs out and in, after a restart, or once they open `app` again. */
export type TakesEffect = "now" | "sign out" | "restart" | "app restart";
export type RecipeParams = Record<string, string | number>;
export interface RecipeStep { kind: "recipe"; id: string; params: RecipeParams }
export type RecipeParam = { values: string[] } | { min: number; max: number };

type Written = Record<string, number | string>;
interface RecipeValue { key: string; name: string; type: RegistryType; value?: Written; from?: string; /** Windows' own switch for the setting, when the recipe sets more besides. */ main?: true;
  /** The number holds more than this setting: only this bit says which of the param's values it is. */
  bit?: number;
  /** Other values Windows or other apps write that mean one of the param's words, by what's read. */
  same?: Record<string, string>;
  /** What other values mean, in a word, where none of the param's words says it. */
  names?: Record<string, string>;
  /** The param's word that a missing value means, where the recipe has no `windows`. */
  unset?: string;
}
export interface Recipe {
  id: string;
  title: string;
  /** What it's for, for the person on the settings page and for the model. */
  when: string;
  /** What only the model needs, like what to read before proposing it. Never on screen. */
  modelNote?: string;
  params: Record<string, RecipeParam>;
  /** Rig's sentence for the card, by the value of the recipe's one param, or one sentence. */
  does: string | Record<string, string>;
  takesEffect: TakesEffect;
  app?: string;
  registry?: RecipeValue[];
  policy?: (Omit<RecipeValue, "key"> & { scope: "machine" | "user"; key: string })[];
  service?: { name: string; startType: Record<string, ServiceStart> };
  /**
   * For a recipe that sets a policy: the value the person's own switch in Windows' Settings writes, which applies while the
   * policy isn't set. Also Windows' own default, kept beside a value that isn't set. Only read, never written. `off` is what it holds when they turned it off; anything else is `set`.
   * With `forEveryone` it's the other way round: a policy for the whole PC that, when off, wins over what the recipe sets for the person's account.
   */
  own?: { key: string; name: string; off: string; set: string; forEveryone?: true };
  /** Meant to lighten the PC, so its change gets a before-and-after (measure.ts). */
  measure?: true;
  /** A fixed repair script from shorthands/repair.ts, in place of settings. */
  repair?: RepairId;
  /** A setting Windows changes with a command of its own: `registry` is only where Rig reads it. */
  script?: "hibernation";
  /** The recipe that has to be as Windows comes for this one to do anything: fast startup needs hibernation. */
  needs?: string;
  /** Where the Windows settings page lists it. */
  group: RecipeGroup;
  /** The cost of the change in one sentence, shown before it on the card and the settings page. Set on recipes that help only some PCs. */
  caution?: string;
  /** The PCs it's meant for: a desktop or a laptop, at most this much memory, or a note when Rig can't tell. */
  fits?: RecipeFits;
  /** How the settings page names a value whose word doesn't read well on its own. */
  labels?: Record<string, string>;
  /**
   * The value Windows comes with, given where Rig knows it on every Windows it supports: the settings page says it when
   * nothing is set ("Hidden (Windows default)"). The caution and the fit are about the other values; without it, about every value.
   */
  windows?: string;
  /** What Windows comes with, in a word, where no value's own word says it (a recipe with one value, or one called Default). */
  comes?: string;
}

export type RecipeGroup = "privacy" | "start" | "explorer" | "look" | "input" | "system" | "power" | "network" | "performance" | "browsers" | "updates" | "repair";
export interface RecipeFits {
  kind?: "desktop" | "laptop";
  maxMemoryGb?: number;
  note?: string;
}

export const RECIPES = recipesJson.recipes as unknown as Recipe[];

/** Whether a recipe step moves off the value Windows comes with (always, for a recipe that doesn't say which that is). */
function leavesWindows(step: RecipeStep): boolean {
  const own = recipeOf(step.id)?.windows;
  return own === undefined || Object.values(step.params).some((v) => String(v) !== own);
}

/** What a recipe step costs, in one sentence, when it moves off Windows' own value and the recipe has a cost; else undefined. */
export const recipeCaution = (step: RecipeStep): string | undefined => (leavesWindows(step) ? recipeOf(step.id)?.caution : undefined);

/**
 * Why a recipe step's value isn't meant for this PC, in a few words, or null when it is (or Rig can't tell). A tower is a desktop;
 * memory unknown counts as fitting, since the page and the chat then say the limit instead.
 */
export function recipeMisfit(step: RecipeStep, pc: { kind: "tower" | "laptop"; memoryGb?: number }): string | null {
  const f = leavesWindows(step) ? recipeOf(step.id)?.fits : undefined;
  if (!f) return null;
  if (f.kind === "desktop" && pc.kind === "laptop") return "Not for laptops";
  if (f.kind === "laptop" && pc.kind !== "laptop") return "Only for laptops";
  if (f.maxMemoryGb !== undefined && pc.memoryGb !== undefined && pc.memoryGb > f.maxMemoryGb) return `Only for ${f.maxMemoryGb} GB of memory or less`;
  return null;
}

export const recipeOf = (id: unknown): Recipe | undefined => (typeof id === "string" ? RECIPES.find((r) => r.id === id) : undefined);

/** A few recipe steps that go on one card together, for a wish like fewer background apps. */
export interface RecipeSet { id: string; title: string; when: string; steps: { id: string; params: RecipeParams }[] }
export const RECIPE_SETS = recipesJson.sets as unknown as RecipeSet[];

/** A set's steps, ready for a card. */
export function setSteps(id: string): RecipeStep[] {
  const set = RECIPE_SETS.find((x) => x.id === id);
  if (!set) throw new Error(`No recipe set ${id}`);
  return set.steps.map((s) => ({ kind: "recipe", id: s.id, params: { ...s.params } }));
}

export const paramWords = (name: string, p: RecipeParam) =>
  "values" in p ? `${name} must be ${p.values.slice(0, -1).join(", ")}${p.values.length > 1 ? " or " : ""}${p.values.at(-1)}` : `${name} must be a whole number from ${p.min} to ${p.max}`;

/** The recipe step with only the params its recipe takes, or what is wrong with it. */
export function canonicalRecipe(raw: unknown): RecipeStep | string {
  const r = (raw ?? {}) as { id?: unknown; params?: unknown };
  const recipe = recipeOf(r.id);
  if (!recipe) return "This isn't one of Rig's recipes";
  const given = r.params && typeof r.params === "object" && !Array.isArray(r.params) ? (r.params as Record<string, unknown>) : {};
  const params: RecipeParams = {};
  for (const [name, p] of Object.entries(recipe.params)) {
    const v = given[name];
    const ok = "values" in p ? typeof v === "string" && p.values.includes(v) : typeof v === "number" && Number.isSafeInteger(v) && v >= p.min && v <= p.max;
    if (!ok) return paramWords(name, p);
    params[name] = v as string | number;
  }
  const extra = Object.keys(given).find((k) => !Object.hasOwn(recipe.params, k));
  if (extra !== undefined) {
    const names = Object.keys(recipe.params);
    return names.length ? `${recipe.id} takes only ${names.join(" and ")}` : `${recipe.id} takes no params: give it {}`;
  }
  return { kind: "recipe", id: recipe.id, params };
}

const pick = <T>(params: RecipeParams, map: Record<string, T> | undefined, from: string | undefined): T | number | undefined => {
  if (from !== undefined) return params[from] as number;
  const [word] = Object.values(params);
  return map && typeof word === "string" && Object.hasOwn(map, word) ? map[word] : undefined;
};

/** Rig's sentence for this recipe step. */
export function recipeDoes(step: RecipeStep): string {
  const recipe = recipeOf(step.id)!;
  if (typeof recipe.does === "string") return recipe.does;
  return pick(step.params, recipe.does, undefined) as string;
}

const word = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/**
 * What an unset value means. A policy that isn't set leaves the choice to the program's own setting (Edge's or Brave's for
 * a policy under theirs, Windows' for the rest), so "Not set" there would hide that the program still does what its
 * own setting says. A plain registry value that's missing is only "Not set": Rig doesn't know the default.
 */
function unsetWords(recipe: Recipe): string {
  const owner = policyOwner(recipe);
  return owner ? `${owner} own setting` : "Not set";
}

/** Whose own setting applies while a recipe's policy isn't set, as "Edge's", "Brave's" or "Windows'"; undefined without a policy. */
export function policyOwner(recipe: Recipe): string | undefined {
  const [policy] = recipe.policy ?? [];
  if (!policy) return undefined;
  return /^Microsoft\\Edge(\\|$)/i.test(policy.key) ? "Edge's" : /^BraveSoftware(\\|$)/i.test(policy.key) ? "Brave's" : "Windows'";
}

/** The param's word for what's read at one of a recipe's registry places, or undefined when it's none of them. */
export function registryWord(v: Pick<RecipeValue, "value" | "bit" | "same">, read: string): string | undefined {
  if (!v.value) return undefined;
  const words = Object.entries(v.value), n = /^\d+$/.test(read.trim()) ? Number(read) : NaN;
  const hit = words.find(([, w]) => String(w) === read) ?? (v.bit !== undefined && Number.isSafeInteger(n) ? words.find(([, w]) => (Number(w) & v.bit!) === (n & v.bit!)) : undefined);
  return hit?.[0] ?? v.same?.[read];
}

/**
 * A recipe that sets one value, as a person reads it: the setting's name, what it is now in the recipe's own words,
 * and what it becomes. `read` is the value the helper read (null when it isn't set); leave it out before Rig has read.
 * Null for a recipe that sets more than one value or a service, which its card shows in full.
 */
export function recipeSetting(step: RecipeStep, read?: string | null): { name: string; now?: string; after: string; turn?: "on" | "off" } | null {
  const recipe = recipeOf(step.id);
  const values = [...(recipe?.registry ?? []), ...(recipe?.policy ?? [])];
  if (!recipe || recipe.service || values.length !== 1) return null;
  const [v] = values;
  const given = v.from !== undefined ? step.params[v.from] : Object.values(step.params)[0];
  if (given === undefined || (v.from === undefined && !v.value)) return null;
  const after = typeof given === "number" ? String(given) : word(given);
  const back = typeof read === "string" ? registryWord(v, read) : undefined;
  // A value Rig has no word for is said to be another one, never shown as a bare number.
  const now = read === undefined ? undefined : read === null ? unsetWords(recipe) : back ? word(back) : v.value ? v.names?.[read] ?? "Something else" : read;
  return { name: recipe.title, now, after, turn: given === "on" || given === "off" ? given : undefined };
}

/** When the change is seen, in plain words. */
export function takesEffectWords(recipe: Recipe): string {
  switch (recipe.takesEffect) {
    case "now": return "Takes effect now.";
    case "sign out": return "Takes effect after you sign out and back in.";
    case "restart": return "Takes effect after a restart.";
    case "app restart": return `Takes effect once you close ${recipe.app ?? "the app"} and open it again.`;
  }
}

/** The one command a recipe step compiles to, built by the shorthands from Rig's table, or what is wrong with the step. */
export function recipeCommand(raw: unknown): Command | string {
  const step = canonicalRecipe(raw);
  if (typeof step === "string") return step;
  const recipe = recipeOf(step.id)!;
  if (recipe.repair) return { ...REPAIRS[recipe.repair], does: recipeDoes(step) };
  if (recipe.script === "hibernation") return { ...hibernateCommand(step.params.state as "on" | "off"), does: recipeDoes(step) };
  const parts: (Command | string)[] = [
    ...(recipe.registry ?? []).map((v) => registryCommand({ key: v.key, name: v.name, type: v.type, value: written(v.type, pick(step.params, v.value, v.from)) })),
    ...(recipe.policy ?? []).map((v) => policyCommand({ scope: v.scope, key: v.key, name: v.name, type: v.type, value: written(v.type, pick(step.params, v.value, v.from)) })),
    ...(recipe.service ? [serviceCommand({ name: recipe.service.name, startType: pick(step.params, recipe.service.startType, undefined) })] : []),
  ];
  const bad = parts.find((p): p is string => typeof p === "string");
  if (bad !== undefined || parts.length === 0) return `Rig's recipe ${recipe.id} can't be built: ${bad ?? "it changes nothing"}`;
  const made = parts as Command[];
  const lines = (f: (c: Command) => string) => [...new Set(made.flatMap((c) => f(c).split("\n")))].join("\n");
  return { does: recipeDoes(step), read: lines((c) => c.read), run: lines((c) => c.run), touches: made.flatMap((c) => c.touches) };
}

/** A number written to a string value is its digits. */
const written = (type: RegistryType, v: number | string | undefined) => (typeof v === "number" && (type === "string" || type === "expandString") ? String(v) : v);
