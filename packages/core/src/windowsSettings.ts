// The Windows settings page: every one of Rig's recipes, grouped, with what each is set to now. The page only shows;
// a change goes through the same card the chat shows. A few read-only scripts read every value, one after another.

import { CLEAR_TEMP_WORDS, type Command, type HelperStep, type TouchChange } from "./change";
import type { Change } from "./client";
import { RECIPES, RECIPE_SETS, STORE_APPS, appCommand, policyOwner, recipeCommand, recipeCaution, recipeMisfit, registryWord, withoutOldGuard, type Recipe, type RecipeGroup, type RecipeSet, type RecipeStep, type StoreApp } from "./shorthand";

/** One value a recipe sets: a registry value (policies included) or how a service starts, with what each param value writes. */
type Place =
  | { kind: "registry"; key: string; name: string; type: "dword" | "qword" | "string"; by: (step: RecipeStep) => string | undefined; /** The one Windows' own switch sets, so it says what the setting is when the others don't match. */ main?: true;
      /** What's read, as the value the recipe would write for the same thing: Windows writes some settings in more ways than one. */ plain: (read: string) => string;
      /** What a value none of the recipe's means, in a word. */ names?: Record<string, string>;
      /** What a missing value means, as the value the recipe would write for it. */ unset?: string }
  | { kind: "service"; name: string; by: (step: RecipeStep) => string | undefined };

/** The settings the page lists: every recipe that sets something. Repairs have their own buttons. */
export const SETTING_RECIPES = RECIPES.filter((r) => !r.repair);

const START_READS: Record<string, string> = { automatic: "Automatic", automaticDelayed: "Automatic", manual: "Manual", disabled: "Disabled" };

function placesOf(r: Recipe): Place[] {
  const written = (v: NonNullable<Recipe["registry"]>[number], word: string | undefined) => (word === undefined || v.value?.[word] === undefined ? undefined : String(v.value[word]));
  const reg = (key: string, v: NonNullable<Recipe["registry"]>[number]): Place => ({
    kind: "registry", key, name: v.name, type: v.type as "dword" | "qword" | "string", ...(v.main ? { main: true as const } : {}),
    plain: (read) => written(v, registryWord(v, read)) ?? read, names: v.names, unset: written(v, v.unset ?? r.windows),
    by: (step) => {
      const given = v.from !== undefined ? step.params[v.from] : v.value?.[String(Object.values(step.params)[0])];
      return given === undefined ? undefined : String(given);
    },
  });
  return [
    ...(r.registry ?? []).map((v) => reg(v.key, v)),
    ...(r.policy ?? []).map((v) => reg(`${v.scope === "machine" ? "HKLM" : "HKCU"}\\Software\\Policies\\${v.key}`, v)),
    ...(r.service ? [{ kind: "service" as const, name: r.service.name, by: (step: RecipeStep) => START_READS[r.service!.startType[String(Object.values(step.params)[0])]] }] : []),
  ];
}

const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** The most a read script holds, well under what Rig checks, so a few short scripts read everything. */
const SCRIPT_CHARS = 8000;

/**
 * The scripts that read every setting, run one after another. Together they print `n=value` for each place that is
 * set, numbered in the order of the recipes and their places, and nothing for one that isn't, so an empty value and a
 * missing one stay apart. Each Store app that is installed for the person prints `a<n>=` and its version. They only look.
 */
export function settingsReadScripts(recipes: Recipe[] = SETTING_RECIPES, apps: StoreApp[] = STORE_APPS): string[] {
  const appLines = apps.map((a, i) => `Get-AppxPackage -Name ${quote(a.package)} | Select-Object -First 1 -ExpandProperty Version | ForEach-Object { 'a${i}=' + $_ }`);
  // What the person set in Windows' own Settings, which applies while a recipe's policy isn't set.
  const ownLines = recipes.flatMap((r, i) => (r.own ? [`Get-ItemProperty -LiteralPath ${quote(`${r.own.key.slice(0, 4)}:${r.own.key.slice(4)}`)} -Name ${quote(r.own.name)} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty ${quote(r.own.name)} | ForEach-Object { 'o${i}=' + $_ }`] : []));
  const lines = [...recipes.flatMap(placesOf).map((p, i) => p.kind === "service"
    ? `Get-Service -Name ${quote(p.name)} -ErrorAction SilentlyContinue | ForEach-Object { '${i}=' + $_.StartType }`
    : `Get-ItemProperty -LiteralPath ${quote(`${p.key.slice(0, 4)}:${p.key.slice(4)}`)} -Name ${quote(p.name || "(default)")} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty ${quote(p.name || "(default)")} | ForEach-Object { '${i}=' + $_ }`), ...ownLines, ...appLines];
  const scripts: string[] = [];
  for (const line of lines) {
    const last = scripts.length - 1;
    if (last >= 0 && scripts[last].length + line.length + 1 <= SCRIPT_CHARS) scripts[last] += `\n${line}`;
    else scripts.push(line);
  }
  return scripts;
}

/**
 * What each setting is now, by recipe id, from what the scripts printed: each place's value, or null where it isn't set.
 * A Store app is under `app:` and its package name, with its version, or null when it isn't installed. What the person
 * set in Windows' own Settings is under `own:` and the recipe's id.
 * A setting that wasn't read is missing, so the page never takes a read that didn't finish for "not set".
 */
export type SettingsRead = Map<string, (string | null)[]>;

/** What the helper prints in place of a read that ran out of time (Commands.cs). */
const TIMED_OUT = /^The read didn't finish in \d+ seconds/;
const VALUE_LINE = /^([ao]?)(\d+)=(.*)$/;

/**
 * Whether a script's output can be trusted as its whole answer: it didn't run out of time, and it isn't only an error.
 * A script whose values are all unset prints nothing, which is a full answer.
 */
export function settingsPartRead(printed: string | null | undefined): boolean {
  if (printed == null || TIMED_OUT.test(printed.trim())) return false;
  const lines = printed.split(/\r?\n/).filter((l) => l.trim());
  return lines.length === 0 || lines.some((l) => VALUE_LINE.test(l));
}

/** The numbered places, apps and values of Windows' own one read script answers for. */
function answersFor(script: string): { places: number[]; apps: number[]; owns: number[] } {
  const places: number[] = [], apps: number[] = [], owns: number[] = [];
  for (const m of script.matchAll(/'([ao]?)(\d+)='/g)) (m[1] === "a" ? apps : m[1] === "o" ? owns : places).push(Number(m[2]));
  return { places, apps, owns };
}

/**
 * `printed` is either one text that answers for everything, or one entry per script from `settingsReadScripts`, in
 * order, with null for a script that hasn't run. A script that didn't run, ran out of time or printed only an error
 * leaves its settings out.
 */
export function parseSettingsRead(printed: string | (string | null)[], recipes: Recipe[] = SETTING_RECIPES, apps: StoreApp[] = STORE_APPS): SettingsRead {
  const got = new Map<number, string>(), gotApp = new Map<number, string>(), gotOwn = new Map<number, string>();
  const unread = new Set<number>(), unreadApp = new Set<number>(), unreadOwn = new Set<number>();
  const parts = typeof printed === "string" ? [printed] : printed;
  if (typeof printed !== "string") {
    settingsReadScripts(recipes, apps).forEach((script, i) => {
      if (settingsPartRead(parts[i])) return;
      const a = answersFor(script);
      a.places.forEach((n) => unread.add(n));
      a.apps.forEach((n) => unreadApp.add(n));
      a.owns.forEach((n) => unreadOwn.add(n));
    });
  }
  for (const line of parts.filter((x): x is string => x != null).join("\n").split(/\r?\n/)) {
    const m = VALUE_LINE.exec(line);
    const into = m?.[1] === "a" ? gotApp : m?.[1] === "o" ? gotOwn : got;
    if (m && !into.has(Number(m[2]))) into.set(Number(m[2]), m[3]);
  }
  const out: SettingsRead = new Map();
  apps.forEach((a, i) => { if (!unreadApp.has(i)) out.set(`app:${a.package}`, [gotApp.get(i) ?? null]); });
  recipes.forEach((r, i) => { if (gotOwn.has(i)) out.set(`own:${r.id}`, [gotOwn.get(i)!]); });
  let n = 0;
  for (const [at, r] of recipes.entries()) {
    const first = n;
    const values = placesOf(r).map((p) => {
      const v = got.get(n++);
      if (v === undefined) return null;
      // Windows PowerShell reads a dword as a signed number.
      return p.kind === "registry" && p.type === "dword" && /^-\d+$/.test(v) ? String(Number(v) + 2 ** 32) : v;
    });
    // A policy that may win over the values is part of the answer.
    let whole = !(r.own?.forEveryone && unreadOwn.has(at));
    for (let i = first; i < n; i++) if (unread.has(i)) whole = false;
    if (whole) out.set(r.id, values);
  }
  return out;
}

/** What a setting is now, as the page says it. */
export type SettingNow =
  | { kind: "unread" }
  /** Set to one of the recipe's values: `value` is that value, the param's word or number. */
  | { kind: "value"; value: string | number }
  /** None of its places are set, so Windows' own setting applies. */
  | { kind: "windows" }
  /** None of its places are set, and this is what the person chose in Windows' own Settings; or a policy turns it off for everyone. */
  | { kind: "own"; value: string }
  /** Set, but not to any of the recipe's values: by another app, an organization, or by hand. `is` is what it's set to, in a word, when that can be said. */
  | { kind: "other"; is?: string }
  /** Its service isn't on this PC. */
  | { kind: "absent" }
  /** On, but it does nothing while another setting it needs is off: `needs` is that one's name. */
  | { kind: "waits"; needs: string };

/** What a setting that matches none of the recipe's values is, in a word: its main switch's value, one they all lean to, or what Windows calls it. Never a bare number: that says nothing to a person. */
function otherIs(r: Recipe, places: Place[], read: (string | null)[]): string | undefined {
  const [name, param] = Object.entries(r.params)[0]!;
  const values = "values" in param ? param.values : [];
  const wordOf = (i: number) => values.find((v) => places[i].by({ kind: "recipe", id: r.id, params: { [name]: v } }) === read[i]);
  const main = places.findIndex((p) => p.kind === "registry" && p.main);
  if (main >= 0 && read[main] !== null) { const word = wordOf(main); return word === undefined ? undefined : recipeValueWords(r, word); }
  const set = places.flatMap((_, i) => (read[i] === null ? [] : [i]));
  const [only] = places;
  if (places.length === 1) return only.kind === "service" ? read[0]! : only.names?.[read[0]!];
  const said = [...new Set(set.map((i) => wordOf(i)))];
  return said.length === 1 && said[0] !== undefined ? `Partly ${recipeValueWords(r, said[0]).toLowerCase()}` : "Mixed";
}

/** `own` is what the recipe's `own` value reads: the person's switch in Windows' own Settings, or a policy for everyone. */
export function settingNow(r: Recipe, raw: (string | null)[] | undefined, own?: string | null): SettingNow {
  if (!raw) return { kind: "unread" };
  if (r.own?.forEveryone) {
    if (own === r.own.off) return { kind: "own", value: "off" };
    own = null;
  }
  const places = placesOf(r);
  const plain = raw.map((v, i) => { const p = places[i]; return v !== null && p.kind === "registry" ? p.plain(v) : v; });
  const regs = places.flatMap((p, i) => (p.kind === "registry" ? [i] : []));
  const service = places.findIndex((p) => p.kind === "service");
  if (service >= 0 && plain[service] === null) return { kind: "absent" };
  const unset = regs.filter((i) => plain[i] === null).length;
  // With some of its registry values set, a missing one means what Windows does without it, where Rig knows.
  const read = unset === regs.length ? plain : plain.map((v, i) => { const p = places[i]; return v ?? (p.kind === "registry" ? p.unset ?? null : null); });
  const other = (): SettingNow => { const is = otherIs(r, places, plain); return { kind: "other", ...(is ? { is } : {}) }; };
  // Some set and some not, and no knowing what the missing ones mean: set outside Rig, or a change that didn't finish.
  if (unset < regs.length && regs.some((i) => read[i] === null)) return other();
  // None set and no service to read: Windows' own setting applies.
  if (unset === regs.length && service < 0) return r.own && own != null ? { kind: "own", value: own === r.own.off ? "off" : r.own.set } : { kind: "windows" };
  const compared = unset === regs.length ? [service] : places.map((_, i) => i);
  const [name, param] = Object.entries(r.params)[0]!;
  const candidates: (string | number)[] = "values" in param ? param.values : regs.map((i) => Number(read[i])).filter(Number.isInteger).slice(0, 1);
  const match = candidates.find((value) => {
    const step: RecipeStep = { kind: "recipe", id: r.id, params: { [name]: value } };
    return compared.every((i) => places[i].by(step) === undefined || places[i].by(step) === read[i]);
  });
  return match !== undefined ? { kind: "value", value: match } : other();
}

/** What a setting is now by a read of them all. */
function nowIn(r: Recipe, read: SettingsRead | null): SettingNow {
  const now = settingNow(r, read?.get(r.id), read?.get(`own:${r.id}`)?.[0]);
  const needs = r.needs ? RECIPES.find((x) => x.id === r.needs) : undefined;
  if (!needs || (now.kind !== "windows" && !(now.kind === "value" && now.value === r.windows))) return now;
  const other = nowIn(needs, read);
  return (other.kind === "value" || other.kind === "own") && other.value !== needs.windows ? { kind: "waits", needs: needs.title } : now;
}

/** The PC a setting is judged for. `os` is Windows as it names itself ("Windows 11 Pro"), `cpu` the processor's name. */
export interface SettingsPC { kind: "tower" | "laptop"; memoryGb?: number; os?: string; cpu?: string; /** A work or school manages it. */ managed?: boolean }

/** Policies only Windows Enterprise and Education follow, by the recipe that sets them. */
const ENTERPRISE_ONLY = new Set(["consumerFeatures", "lockScreen"]);
/** Settings for parts of Windows that Windows 10 doesn't have. */
const ELEVEN_ONLY = new Set(["taskbarAlignment", "widgets", "startLayout", "startRecommendations", "endTaskOnTaskbar", "classicContextMenu", "explorerHomeGallery", "settingsHome", "batteryPercent", "recall"]);
/** Processors from before Copilot+ PCs, which Recall needs. One Rig doesn't know counts as able to have it. */
const BEFORE_COPILOT = /\bi[3579]-\d|\bRyzen(?:\(TM\))? (?:Threadripper |[3579] )(?:PRO )?\d{4}|\bXeon\b|\bPentium\b|\bCeleron\b/i;

/** Whether a work or school decides a setting on this PC: it's a policy, and they manage the PC. Rig changes it neither way. */
export const settingLocked = (id: string, pc: SettingsPC): boolean => !!pc.managed && !!RECIPES.find((r) => r.id === id)?.policy?.length;

/** Why a setting's change does nothing on this PC, or isn't meant for it, in a few words, or null. */
export function settingMisfit(step: RecipeStep, pc: SettingsPC): string | null {
  if (settingLocked(step.id, pc)) return "Your work or school decides it";
  const no = recipeMisfit(step, pc);
  if (no) return no;
  const leaves = Object.values(step.params)[0] !== RECIPES.find((r) => r.id === step.id)?.windows;
  if (leaves && ENTERPRISE_ONLY.has(step.id) && pc.os && !/enterprise|education|ltsc/i.test(pc.os)) return "Only Windows Enterprise and Education follow it";
  if (leaves && ELEVEN_ONLY.has(step.id) && /\bWindows 10\b/i.test(pc.os ?? "")) return "Only Windows 11 has it";
  if (step.id === "recall" && pc.cpu && BEFORE_COPILOT.test(pc.cpu)) return "Only Copilot+ PCs have it";
  return null;
}

/** Whether a row belongs in its group's list: not one that can't do anything here, unless it's set and could be put back. A search still finds it. */
export const settingApplies = (row: SettingRow) => row.now.kind !== "absent" && (row.misfit === null || row.now.kind === "value" || row.now.kind === "other");

/** One row of the page: the setting, what it is now, and whether it suits this PC. */
export interface SettingRow {
  recipe: Recipe;
  now: SettingNow;
  /** Why the change isn't meant for this PC, or null. Putting Windows' own value back is always open. */
  misfit: string | null;
  /** A work or school decides it, so Windows' own value can't be put back from here either. */
  locked: boolean;
  /** The cost of the change, shown on the row before the person opens it. */
  caution?: string;
}

export const GROUP_TITLES: Record<Exclude<RecipeGroup, "repair">, string> = {
  privacy: "Privacy and ads", start: "Start and taskbar", explorer: "File Explorer", look: "How Windows looks",
  input: "Mouse and keyboard", system: "System", power: "Sleep and power", network: "Network",
  performance: "Performance", browsers: "Browsers", updates: "Windows Update",
};

/** The page's groups in order, each with its rows, kept to the ones whose title or sentences hold every word searched for. */
export function settingGroups(read: SettingsRead | null, pc: SettingsPC, search = ""): { group: Exclude<RecipeGroup, "repair">; title: string; rows: SettingRow[] }[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const text = (r: Recipe) => [r.title, r.when, ...(typeof r.does === "string" ? [r.does] : Object.values(r.does))].join(" ").toLowerCase();
  return (Object.keys(GROUP_TITLES) as Exclude<RecipeGroup, "repair">[]).map((group) => ({
    group, title: GROUP_TITLES[group],
    rows: SETTING_RECIPES.filter((r) => r.group === group && words.every((w) => text(r).includes(w) || GROUP_TITLES[group].toLowerCase().includes(w))).map((recipe) => {
      const first = Object.entries(recipe.params)[0];
      const change: RecipeStep = { kind: "recipe", id: recipe.id, params: first ? { [first[0]]: "values" in first[1] ? first[1].values.find((v) => v !== recipe.windows) ?? first[1].values[0] : first[1].max } : {} };
      return { recipe, now: nowIn(recipe, read), misfit: settingMisfit(change, pc), locked: settingLocked(recipe.id, pc), caution: recipeCaution(change) };
    }),
  })).filter((g) => g.rows.length > 0);
}

/** What each of a recipe step's places reads once the step is made, in the order the read scripts read them; null where it writes nothing. */
export function recipeWrites(step: RecipeStep): (string | null)[] {
  const r = RECIPES.find((x) => x.id === step.id);
  return r ? placesOf(r).map((p) => p.by(step) ?? null) : [];
}

/** What each of a recipe's places reads on a Windows nobody has changed: no registry value set, and its service as it comes. */
export function windowsRead(r: Recipe): (string | null)[] {
  const own = r.windows ?? (r.service ? Object.keys(r.service.startType).find((v) => v === "on") : undefined);
  return placesOf(r).map((p) => (p.kind === "service" && own !== undefined ? p.by({ kind: "recipe", id: r.id, params: { _: own } }) ?? null : null));
}

/** One Store app on the page: whether it's installed for the person now. */
export interface StoreAppRow {
  app: StoreApp;
  /** Its version when installed, null when it isn't, undefined before the read. */
  installed: string | null | undefined;
}

/** The Store apps the page lists, kept to the ones whose name or use holds every word searched for. */
export function storeAppRows(read: SettingsRead | null, search = ""): StoreAppRow[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return STORE_APPS.filter((a) => words.every((w) => `${a.title} ${a.does} store apps remove uninstall`.toLowerCase().includes(w)))
    .map((app) => ({ app, installed: read?.has(`app:${app.package}`) ? read.get(`app:${app.package}`)![0] : undefined }));
}

/** The step that removes a Store app: the app shorthand's Store uninstall, the same one the chat proposes. */
export function storeAppStep(app: StoreApp): HelperStep {
  return { kind: "command", cmd: appCommand({ id: app.store, action: "uninstall", source: "msstore" }) as Command };
}

/** One of Rig's sets on the page, for this PC: the steps still to make, leaving out the ones already set and the ones not meant for it. */
export interface SetRow {
  set: RecipeSet;
  /** Not set that way yet, and meant for this PC. Before the read, every step meant for it. */
  todo: RecipeStep[];
  /** Already set that way. */
  made: number;
  /** Not meant for this PC, so left out. */
  unfit: number;
}

/** Whether a step's value holds now: set to it, or it's the value Windows comes with and nothing is set. */
function holds(step: RecipeStep, read: SettingsRead): boolean {
  const r = RECIPES.find((x) => x.id === step.id);
  if (!r) return false;
  const now = nowIn(r, read);
  const want = Object.values(step.params)[0];
  return now.kind === "value" || now.kind === "own" ? now.value === want : now.kind === "windows" && r.windows !== undefined && r.windows === want;
}

export function setRows(read: SettingsRead | null, pc: SettingsPC): SetRow[] {
  return RECIPE_SETS.map((set) => setRow(set, read, pc));
}

/** One set's row for this PC, Rig's own or one made from another PC's settings. */
export function setRow(set: RecipeSet, read: SettingsRead | null, pc: SettingsPC): SetRow {
  const steps: RecipeStep[] = set.steps.map((s) => ({ kind: "recipe", id: s.id, params: { ...s.params } }));
  const fit = steps.filter((s) => !settingMisfit(s, pc));
  const todo = read ? fit.filter((s) => !holds(s, read)) : fit;
  return { set, todo, made: fit.length - todo.length, unfit: set.steps.length - fit.length };
}

/**
 * The setting a step in Changes made, when it's one of the settings page's: the recipe step itself, or the command it
 * compiled to, found by its change script. Undefined for anything else, like a command Claude wrote.
 */
export function settingStepOf(step: { kind: string; cmd?: Command; id?: string; params?: RecipeStep["params"] }): RecipeStep | undefined {
  if (step.kind === "command" && step.cmd) return settingByRun(step.cmd.run);
  if (step.kind === "recipe" && SETTING_RECIPES.some((r) => r.id === step.id)) return { kind: "recipe", id: step.id!, params: { ...step.params } };
  return undefined;
}

/** Each setting's step by the change script it compiles to, so a change in Changes can be read back as the setting it made. */
let byRun: Map<string, RecipeStep> | null = null;
function settingByRun(run: string): RecipeStep | undefined {
  byRun ??= new Map(SETTING_RECIPES.flatMap((r) => {
    const [name, p] = Object.entries(r.params)[0]!;
    return "values" in p ? p.values.map((value): [string, RecipeStep] => {
      const step: RecipeStep = { kind: "recipe", id: r.id, params: { [name]: value } };
      return [(recipeCommand(step) as Command).run, step];
    }) : [];
  }));
  const found = byRun.get(withoutOldGuard(run));
  if (found) return found;
  // A number setting: try each number in the script.
  for (const r of SETTING_RECIPES) {
    const [name, p] = Object.entries(r.params)[0]!;
    if ("values" in p) continue;
    for (const n of new Set((run.match(/\d+/g) ?? []).map(Number))) {
      if (n < p.min || n > p.max) continue;
      const step: RecipeStep = { kind: "recipe", id: r.id, params: { [name]: n } };
      const cmd = recipeCommand(step);
      if (typeof cmd !== "string" && cmd.run === run) return step;
    }
  }
  return undefined;
}

/**
 * The Windows settings another PC has from Rig now, newest first, one per setting, as a set to make here. Only changes
 * still made count, and only Rig's own settings, never a command Claude wrote, so nothing here is new to Rig's checks.
 */
export function copiedSet(from: { id: string; name: string }, changes: Change[]): RecipeSet | null {
  const seen = new Set<string>();
  const steps: RecipeSet["steps"] = [];
  for (const c of [...changes].sort((a, b) => b.at.localeCompare(a.at))) {
    if (c.status !== "applied") continue;
    for (const a of c.applied) {
      const step = settingStepOf(a.step as Parameters<typeof settingStepOf>[0]);
      if (!step || seen.has(step.id)) continue;
      seen.add(step.id);
      steps.push({ id: step.id, params: step.params });
    }
  }
  return steps.length ? { id: `copy:${from.id}`, title: `Your settings from ${from.name}`, when: "", steps } : null;
}

/** What Changes says a set's change was for, so the page can find them again to undo the whole set. */
export const setWhy = (set: RecipeSet) => `You chose “${set.title}” on the Windows settings page.`;

/** Rig's temp files cleaner, on the same page: the step, and whether a search finds it. */
export const CLEAR_TEMP_STEP: HelperStep = { kind: "native", op: { name: "clearTemp" } };
export function clearTempShown(search: string): boolean {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const said = `${CLEAR_TEMP_WORDS.title} ${CLEAR_TEMP_WORDS.does} temporary clean up clear junk free space delete`.toLowerCase();
  return words.every((w) => said.includes(w));
}

const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Values named for the act of changing them, as the state they leave: extensions are Shown, not Show. */
const STATE_WORDS: Record<string, string> = { show: "Shown", hide: "Hidden" };

/** A recipe value as a person reads it: its word, or a number with its unit. */
export function recipeValueWords(r: Recipe, value: string | number): string {
  if (typeof value === "number") return Object.keys(r.params)[0] === "ms" ? `${value} ms` : String(value);
  return r.labels?.[value] ?? STATE_WORDS[value] ?? capFirst(value);
}

/** What Windows comes with, in a word, where Rig knows it: On, Hidden, Short menu. */
function comesWord(r: Recipe): string | undefined {
  if (r.comes) return r.comes;
  const word = r.windows === undefined ? undefined : recipeValueWords(r, r.windows);
  return word === "Default" ? undefined : word;
}

/** Whether a setting isn't as Windows comes, as far as Rig can tell. One whose default Rig doesn't know isn't said to be changed. */
export function settingChanged(r: Recipe, now: SettingNow): boolean {
  if (now.kind === "other") return true;
  // A switch in Windows' own Settings comes on.
  if (now.kind === "own") return now.value !== r.own?.set;
  if (now.kind !== "value") return false;
  const fresh = settingNow(r, windowsRead(r));
  if (fresh.kind === "value") return now.value !== fresh.value;
  if (r.windows !== undefined) return now.value !== r.windows;
  return r.comes ? recipeValueWords(r, now.value) !== r.comes : !!r.policy;
}

/** Whether Rig can't say if a setting is as Windows comes: it's set, and what Windows comes with differs between PCs. */
export const settingUnsure = (r: Recipe, now: SettingNow): boolean =>
  now.kind === "unread" || (now.kind === "value" && !settingChanged(r, now) && r.windows === undefined && !r.comes && settingNow(r, windowsRead(r)).kind !== "value");

/**
 * What a setting is now, in words for a sentence: the value's word, and, where nothing is set, the value Windows comes
 * with when Rig knows it ("Hidden (Windows default)"), or else whose own setting applies.
 */
export function settingNowWords(r: Recipe, now: SettingNow, word = "PC"): string {
  if (now.kind !== "windows") return settingStateWords(r, now, word);
  const comes = comesWord(r);
  if (comes) return `${comes} (Windows default)`;
  if (r.windows !== undefined) return "Windows default";
  const owner = policyOwner(r);
  return owner ? `Not set, so ${owner} own setting applies` : "Not set, so Windows uses its own default";
}

/**
 * A setting's change as a person reads it, from what Rig read before and after it: the setting's name and its state
 * each side, like Hidden → Shown. Null when what was read doesn't show the value the step set, so the raw values show.
 */
export function recipeChangeWords(step: RecipeStep, touches: TouchChange[]): { name: string; before: string; after: string } | null {
  const r = RECIPES.find((x) => x.id === step.id);
  if (!r) return null;
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const places = placesOf(r);
  const found = places.map((p) => touches.find(({ touch: t }) => (p.kind === "registry" ? t.kind === "registry" && same(t.key, p.key) && same(t.value ?? "", p.name) : t.kind === "service" && same(t.name, p.name))));
  if (found.some((t) => !t)) return null;
  const nowOf = (side: "before" | "after") => settingNow(r, found.map((t) => t![side]));
  const before = nowOf("before");
  const after = nowOf("after");
  const want = Object.values(step.params)[0];
  const set = after.kind === "value" ? after.value === want : after.kind === "windows" && r.windows === want;
  if (!set) return null;
  const words = (now: SettingNow) => (now.kind === "windows" && r.windows !== undefined ? recipeValueWords(r, r.windows) : settingStateWords(r, now));
  return { name: r.title, before: words(before), after: words(after) };
}

/**
 * What a setting is, as its row says it in one column: the value's word (On, Off, Shown), the one Windows comes with
 * when nothing is set, "Windows decides" where Rig can't say, or what it is and that it was set outside Rig. No "now" under it: a row only ever says what it is now.
 */
export function settingStateWords(r: Recipe, now: SettingNow, word = "PC"): string {
  switch (now.kind) {
    case "unread": return "Not read";
    case "value": return (now.value === r.windows ? comesWord(r) : undefined) ?? recipeValueWords(r, now.value);
    // Where Rig knows what Windows comes with, that's what it is now. A policy that isn't set, or a default that differs
    // between versions of Windows, is Windows' (or the browser's) to say.
    case "windows": return comesWord(r) ?? `${(policyOwner(r) ?? "Windows'").replace(/'s?$/, "")} decides`;
    case "own": return now.value === r.windows ? recipeValueWords(r, now.value) : `${recipeValueWords(r, now.value)}, set ${r.own?.forEveryone ? "for everyone here" : "in Windows"}`;
    case "other": return now.is ? `${now.is}, set outside Rig` : "Set outside Rig";
    case "absent": return `Not on this ${word}`;
    case "waits": return `Off while ${now.needs.toLowerCase()} is off`;
  }
}

/** A read's printed text as a person sees it: `absent` when all it said is that the value, key or service isn't there. */
export interface ReadShown { absent: boolean; text: string }

/** The first line of a PowerShell error record, in Windows PowerShell's form (`Name : message`) or PowerShell 7's (`Name: message`). */
const ERROR_START = /^((?:Get|Set|New|Remove|Test|Start|Stop|Restart|Invoke|Import|Select|ForEach|Where|Out|Write|Add|Clear|Copy|Move|Rename|Enable|Disable|Register|Unregister|Resolve|Join|Split|Measure|Sort|Format|ConvertTo|ConvertFrom)-[A-Z][A-Za-z]*) ?: (.*)$/;
/** The lines Windows PowerShell puts under an error's message: where it happened and its category. */
const ERROR_TAIL = /^(At (line:\d+|.+:\d+ char:\d+)|\s*\+ )/;
const NOT_FOUND = /does not exist at path|Cannot find path .+ because it does not exist|Cannot find any service with service name|ItemNotFoundException|PathNotFound|NoServiceFoundForGivenName/i;

function notFoundName(message: string): string | null {
  return /Property (\S+) does not exist/i.exec(message)?.[1] ?? /service name '([^']+)'/i.exec(message)?.[1] ?? null;
}

/**
 * Turns a read script's printed text into what a person can use. A value, key or service that isn't there is a plain
 * "Not there" instead of PowerShell's error record; any other error keeps its message, cut short, without the lines
 * about where it happened. Everything else stays as printed.
 */
export function readShown(printed: string): ReadShown {
  const lines = printed.replace(/\r\n?/g, "\n").split("\n");
  const out: { text: string; absent: boolean }[] = [];
  const plain = (from: number, to: number) => { for (let j = from; j <= to; j++) if (lines[j].trim()) out.push({ text: lines[j], absent: false }); };
  for (let i = 0; i < lines.length; i++) {
    const start = ERROR_START.exec(lines[i]);
    if (!start) { plain(i, i); continue; }
    const first = i;
    const said = [start[2]];
    while (i + 1 < lines.length && lines[i + 1].trim() && !ERROR_TAIL.test(lines[i + 1])) said.push(lines[++i].trim());
    let tail = "";
    while (i + 1 < lines.length && (ERROR_TAIL.test(lines[i + 1]) || !lines[i + 1].trim())) tail += `${lines[++i]}\n`;
    // With nothing under it (PowerShell 7's one-line errors), the record is its first line alone, and the lines after
    // it are printed text again. A line that only looks like an error's first line is printed text too.
    if (!tail.trim()) { i = first; said.length = 1; }
    const message = said.join(" ").replace(/\s+/g, " ").trim();
    if (!tail.trim() && !NOT_FOUND.test(message)) { plain(first, first); continue; }
    if (NOT_FOUND.test(`${message}\n${tail}`)) {
      const name = notFoundName(message);
      out.push({ text: name ? `${name}: Not there` : "Not there", absent: true });
    } else {
      const short = message.length > 160 ? `${message.slice(0, 159).trimEnd()}…` : message;
      out.push({ text: `Couldn't read this: ${short || "PowerShell gave an error."}`, absent: false });
    }
  }
  if (out.length > 0 && out.every((l) => l.absent)) return { absent: true, text: out.length === 1 ? "Not there" : out.map((l) => l.text).join("\n") };
  return { absent: false, text: out.map((l) => l.text).join("\n") };
}
