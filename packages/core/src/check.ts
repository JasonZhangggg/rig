// Looks up every command a script runs in rules/commands.json and works out
// the script's tier, or refuses it. A command it doesn't know is tier 3 in a
// change (the card shows exactly what runs) and refused in a read; what hides
// what runs, and the hard blocks (`never`), are refused. The helper runs the
// same rules with PowerShell's own parser and has the last word, so every
// test here is one the rules file's `about` describes.

import rulesJson from "./rules/commands.json";
import { fold, scan, Unreadable, type Arg, type Call, type Find } from "./powershell";
import type { Allowed, FoundCommand, Refusal, Refused, Tier, Verdict } from "./change";

export type ScriptUse = "read" | "run" | "undo";

interface Match { starts?: string[]; has?: string[]; prefix?: string[]; contains?: string[]; piped?: boolean; after?: string[]; params?: string[]; built?: string[]; single?: boolean; positional?: boolean; fit?: Record<string, string>; use?: ScriptUse[] }
interface Outcome { says?: string; tier?: Tier; admin?: boolean; never?: string; refused?: string; undoes?: string[]; item?: boolean; runs?: string[]; given?: string[]; only?: string[]; expects?: string[] }
interface Form { starts?: string[]; has?: string[]; params?: string[]; prefix?: string[]; free?: boolean; bare?: boolean }
interface Targets { kind: "path" | "service"; values?: string[]; names?: string[]; renames?: string[]; leaves?: boolean; at?: number[]; write?: boolean; places?: boolean; content?: boolean }
interface Entry extends Outcome { name: string; exe?: boolean; literal?: boolean; blocks?: boolean; read?: Form[]; when?: (Match & Outcome)[]; targets?: Targets; target?: string[] }
interface TextRule { says: string; contains: string[] }
/** A protected place whose values name a program Windows starts by itself: `runs` are the parameters that give it, `writers` the commands that set one, `makers` those that may make the place with no value, `others` those that only read or remove. `empty`: a value written out as nothing names no program, so it may be set. */
interface StartsRule extends TextRule { runs?: string[]; writers?: string[]; makers?: string[]; others?: string[]; empty?: boolean }
interface ReadRoot { root: string; ends?: string[] }
interface Rules {
  version: number;
  maxLength: number;
  disguised: string[];
  exeSuffixes: string[];
  always: string[];
  readParams: string[];
  roots: { known: string[]; flat: string[]; inside: string[] };
  paths: { literal: string[]; literalPrefix: string; values: string[]; constants: string[]; wildcards: string[]; programs: string[]; readKinds: string[]; readRoots: ReadRoot[]; system: string };
  remote: { params: string[]; refused: string };
  writerVerbs: string[];
  adminText: string[];
  safeTypes: string[];
  safeMethods: string[];
  safeStatics: string[];
  engine: string[];
  pinned: string[];
  constructs: Record<string, string>;
  verbs: Record<string, Tier>;
  verbSays: string[];
  unknownCommand: { changes: string[]; never: (TextRule & { args?: string[] })[]; hosts: { says: string; contains: string[]; is: string[] }; code: string[]; inline: string[]; launch: string[]; remote: string[]; fetched: string[] };
  aliases: Record<string, string>;
  neverText: (TextRule & { applies: "any" | "change" })[];
  neverPlaces: { says: string; places: string[]; inside?: boolean; within?: boolean }[];
  protectText: StartsRule[];
  fileEdit: { formats: Record<string, string[]>; never: TextRule[]; tier3: TextRule[]; at: string[]; iniValue: string[]; hidden: string[] };
  commands: Entry[];
}

const R = rulesJson as unknown as Rules;
export const rulesVersion = R.version;
export const ruleWords = (construct: string) => R.constructs[construct];

/** Characters PowerShell reads as quotes, dashes or spaces but that don't look like them, letters that fold into ASCII, and control characters. */
const DISGUISED = new RegExp(`[${R.disguised.map((r) => r.split("-").map((h) => `\\u${h.padStart(4, "0")}`).join("-")).join("")}]`);

/** The form text rules are matched against. The helper does the same; see `about` in the rules. */
function squash(text: string): string {
  let flat = fold(text).replaceAll("hkey_local_machine", "hklm").replaceAll("hkey_current_user", "hkcu").replaceAll("/", "\\")
    .replace(/[`'"+:^ \t\r\n]/g, "").replace(/\\+/g, "\\");
  // Windows reads a path without its `x\..` steps back, its `.` parts and the dots at the end of a part, so the text is matched without them.
  for (let next = flat.replace(/[^\\]+\\\.\.\\/, ""); next !== flat; next = flat.replace(/[^\\]+\\\.\.\\/, "")) flat = next;
  return flat.replace(/\.+\\/g, "\\").replace(/\\+/g, "\\");
}
const fits = (rule: TextRule, flat: string) => rule.contains.some((c) => flat.includes(squash(c)));

/** The never-list words that fit this text, or null. Reads are only held to the entries about secrets. */
export function textOnNeverList(text: string, use: ScriptUse): string | null {
  const flat = squash(text);
  return R.neverText.find((e) => (e.applies === "any" || use !== "read") && fits(e, flat))?.says ?? null;
}

/** What a change to this text would lower, such as UAC or Defender, or null. Such a change is tier 3. */
export function textLowersProtection(text: string): string | null {
  const flat = squash(text);
  return R.protectText.find((e) => fits(e, flat))?.says ?? null;
}

export function textNeedsAdmin(text: string): boolean {
  const flat = squash(text);
  return R.adminText.some((a) => flat.includes(squash(a)));
}

/** What a path names, the way the rules compare places. */
export type PlaceKind = "registry" | "file" | "drive" | "relative" | "name";

/** A path as Rig compares it: folded, / as \, one \ at a time, no \ at the end, and the registry hives as hkcu\, hklm\, hkcr\, hku\ and hkcc\. */
export function placeOf(text: string): string {
  return fold(text).replaceAll("/", "\\").replace(/\\+/g, "\\")
    .replace(/^(microsoft\.powershell\.core\\)?(registry|filesystem)::/, "")
    .replace(/^hkey_current_user(?=\\|$)/, "hkcu").replace(/^hkey_local_machine(?=\\|$)/, "hklm").replace(/^hkey_classes_root(?=\\|$)/, "hkcr")
    .replace(/^hkey_users(?=\\|$)/, "hku").replace(/^hkey_current_config(?=\\|$)/, "hkcc")
    .replace(/^(hkcu|hklm|hkcr|hku|hkcc):\\?/, "$1\\")
    .replace(/^(?![a-z]:\\$)(.+)\\$/, "$1");
}

export function kindOf(place: string): PlaceKind {
  if (/^(hkcu|hklm|hkcr|hku|hkcc)(\\|$)/.test(place)) return "registry";
  if (/^[a-z]:\\/.test(place)) return "file";
  if (/^[a-z][\w.-]+:/.test(place)) return "drive";
  return /[\\:]/.test(place) ? "relative" : "name";
}

/** The touch covers the place when they are the same or the place is inside it. */
export const covers = (touch: string, place: string) => place === touch || place.startsWith(`${touch}\\`);
/** A place Windows would read as another one: a `..` part, a `.` part after a backslash, or, in a file's full path, a part that ends in a dot or a space. */
const dots = (place: string) => /(^|\\)\.\.(\\|$)/.test(place) || /\\\.(\\|$)/.test(place) || (/^[a-z]:\\/.test(place) && /[. ](\\|$)/.test(place));

/** A file named with a colon after its drive letter: a stream, which Windows can read as the file itself (`x.exe::$DATA` is `x.exe`). */
const streamed = (place: string) => /^[a-z]:\\/.test(place) && place.indexOf(":", 2) > 0;
/** Whether a place names a program, script or shortcut by its ending, read the way Windows opens it. */
const programPlace = (place: string) => R.paths.programs.some((p) => place.endsWith(p) || opened(place).endsWith(p));

/** A variable or drive path that decides which program or parameters a command really gets. */
function pinned(name: string): boolean {
  const low = fold(name).replace(/^\$/, "").replace(/^(global|script|local|private):/, "").replace(/^variable:\\?/, "").replace(/^env:\\?/, "env:");
  return R.pinned.includes(low);
}

const shownOf = (args: Arg[]) => args.filter((a) => a.kind !== "block" && !a.redirect);
const isParam = (a: Arg) => a.kind === "switch" || !!a.param;
/** A parameter's name: the part before any colon. */
const headOf = (a: Arg) => a.param ?? fold(a.text).split(":")[0];
/** The value joined to a parameter after its colon, or null when there is no colon. */
const inlineOf = (a: Arg) => (a.text.length > headOf(a).length ? a.text.slice(headOf(a).length + 1) : null);
/**
 * The values a command gives for the listed names: after a parameter (`-execute`, `/tr`), or after a word that ends
 * with = (`binpath=`), joined on or as the next argument.
 */
function valuesFor(shown: Arg[], names: string[]): Arg[] {
  const out: Arg[] = [];
  shown.forEach((a, k) => {
    const joined = names.find((p) => p.endsWith("=") && a.kind !== "hidden" && fold(a.text).startsWith(p));
    if (joined) {
      const rest = a.text.slice(joined.length);
      if (rest) out.push({ kind: "word", text: rest });
      else if (shown[k + 1]) out.push(shown[k + 1]);
      return;
    }
    if (!isParam(a) || !names.some((p) => !p.endsWith("=") && abbreviates(headOf(a), p))) return;
    const inline = inlineOf(a);
    if (inline) out.push({ kind: "word", text: inline });
    else if (shown[k + 1]) out.push(shown[k + 1]);
  });
  return out;
}

/** The program a command line starts: the text in its first double quotes, else its first word. A path with a space in it has to be quoted, as Windows itself would cut it at the space. */
function programOf(text: string): { prog: string; rest: string } {
  const quoted = /^"([^"]+)"/.exec(text);
  if (quoted) return { prog: quoted[1], rest: text.slice(quoted[0].length) };
  const first = /^\S+/.exec(text)?.[0] ?? "";
  return { prog: first, rest: text.slice(first.length) };
}

const U = R.unknownCommand;
const switchLike = (low: string) => /^(-|--|\/)[a-z?]/.test(low);
/** A name Rig takes for a script host or interpreter, which runs code the card can't show. */
const hostName = (base: string) => U.hosts.contains.some((c) => base.includes(c)) || U.hosts.is.includes(base.replace(/[-_.]?(x?64|x?86|32)$/, "").replace(/[\d.]+$/, "").replace(/w$/, "")) || U.hosts.is.includes(base);

/** A name Rig has an `exe` entry for, refuses by name, or takes for a script host. */
const namesProgram = (base: string) => !!base && (R.commands.some((e) => e.exe && fold(e.name) === base) || U.never.some((n) => n.contains.some((c) => base.includes(fold(c)))) || hostName(base));

/**
 * What the arguments of a program Rig doesn't know hide, or null: code the card can't show (a script or program file,
 * a switch that takes code, a file of more arguments) or another computer (a switch that names one, an address).
 */
function hides(texts: string[]): [string, string] | null {
  for (const text of texts) {
    const low = fold(text), head = low.split(/[:=]/)[0];
    // A switch that takes code, or one with code joined straight on (-e"print(1)" reaches the program as -eprint(1)).
    if (switchLike(low) && (U.inline.includes(head) || /[(;{]/.test(low))) return ["inline-code", text];
    if (switchLike(low) && U.launch.some((w) => head.includes(w))) return ["launcher", text];
    if (switchLike(low) && U.remote.some((p) => head.startsWith(p))) return ["other-computer", text];
    if (low.startsWith("@") && low.length > 1) return ["runs-code", text];
    for (const token of low.split(/[\s"'=,;|<>()]+/)) {
      // The piece itself, and each part of it that ends before a colon (a stream, as in x.js::$DATA, or a value joined on).
      const ends = [token, ...[...token.matchAll(/:/g)].map((m) => token.slice(0, m.index))].map((t) => t.replace(/[. ]+$/, ""));
      if (ends.some((t) => U.code.some((x) => t.length > x.length && t.endsWith(x)))) return ["runs-code", text];
      if (/(^|[^0-9.])(\d{1,3}\.){3}\d{1,3}($|[^0-9.])/.test(token)) return ["other-computer", text];
      // Another program named without .exe: by a path, any program Rig has rules for or refuses by name; by a bare word, a shell, script host or launcher.
      const pathed = token.includes("\\") || token.indexOf("/", 1) > 0;
      const last = token.slice(Math.max(token.lastIndexOf("\\"), token.lastIndexOf("/")) + 1).split(":")[0].replace(/[. ]+$/, "").replace(/\.(exe|com)$/, "");
      if (pathed ? namesProgram(last) : last.length > 1 && hostName(last)) return ["runs-code", text];
    }
  }
  return null;
}
/** A command line's arguments as separate words, quotes dropped. */
const wordsOf = (rest: string) => [...rest.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]).filter(Boolean);

/**
 * What is wrong with the program a change would have Windows start later (a service, a scheduled task, a startup
 * entry), or null. It runs out of Rig's sight, so it must be an app's own .exe by its full path: not a Windows tool,
 * a shell, a script host, or any program Rig has rules for, which could do then what Rig refuses now; and what it is
 * given may hide no code and name no other computer. `native`: the command is a program, not a cmdlet. `given`: arguments
 * written apart from the program (`-Argument`).
 */
function startsLater(values: Arg[], native: boolean, given: Arg[] = []): string | null {
  if (!values.length) return "no program named";
  if (given.some((v) => v.kind === "hidden")) return "arguments worked out while the script runs";
  for (const v of values) {
    if (v.kind === "hidden") return "a program worked out while the script runs";
    const text = v.text.trim();
    // PowerShell can't be relied on to hand a program double quotes inside an argument, so for sc, schtasks and reg the path has no spaces and no quotes.
    if (native && text.includes('"')) return text;
    const { prog, rest } = programOf(text);
    const place = placeOf(prog), base = place.slice(place.lastIndexOf("\\") + 1).replace(/\.exe$/, "");
    const ok = /^[a-z]:\\/.test(place) && place.endsWith(".exe") && !/[%$`~*?]/.test(text) && !dots(place) && !`${place}\\`.includes("\\windows\\")
      && !R.commands.some((e) => e.exe && fold(e.name) === base) && !U.never.some((n) => n.contains.some((c) => base.includes(fold(c))))
      && !hostName(base) && !U.fetched.some((f) => place.includes(f));
    if (!ok) return prog || text || "no program named";
    const hid = hides([...wordsOf(rest), ...given.flatMap((g) => wordsOf(g.text))]);
    if (hid) return `${prog} ${hid[1]}`;
  }
  return null;
}

/** Matches a listed parameter the way PowerShell does, in either direction: `-co` and `-computername` both fit `-comp`. */
const abbreviates = (head: string, listed: string) => head.length > 1 && (listed.startsWith(head) || head.startsWith(listed));

/** The arguments right after a listed parameter, or joined to it after a colon. */
function valuesAfter(shown: Arg[], params: string[]): Arg[] {
  const out: Arg[] = [];
  shown.forEach((a, k) => {
    if (!isParam(a) || !params.some((p) => abbreviates(headOf(a), p))) return;
    const inline = inlineOf(a);
    if (inline) out.push({ kind: "word", text: inline });
    else if (shown[k + 1]) out.push(shown[k + 1]);
  });
  return out;
}

function matches(m: Match, call: Call, use: ScriptUse, strict: boolean, exe: boolean): boolean {
  if (m.use && !m.use.includes(use)) return false;
  const shown = m.after ? valuesAfter(shownOf(call.args), m.after) : shownOf(call.args);
  const t = shown.map((a) => fold(a.text)), unseen = strict && shown.some((a) => a.kind === "hidden");
  const list = (xs?: string[]) => xs?.map(fold);
  const starts = list(m.starts), has = list(m.has), prefix = list(m.prefix), contains = list(m.contains);
  if (m.piped && !call.piped) return false;
  if (m.after && !shown.length) return false;
  // A cmdlet's parameter is only ever a parameter: a quoted '-Program' is a value.
  const named = (x: string, k: number) => exe || !x.startsWith("-") || isParam(shown[k]);
  if (starts && !starts.every((want, k) => (t[k] === want && named(want, k)) || (strict && shown[k]?.kind === "hidden"))) return false;
  if (has && !unseen && !t.some((x, k) => has.includes(x) && named(x, k))) return false;
  // A program gets its arguments as text, so a hidden one may be anything; a cmdlet's hidden argument can only be a value.
  const prefixUnseen = unseen && (exe || !!m.after);
  const fitsPrefix = (x: string, a: Arg) => prefix!.some((p) => x.startsWith(p) || (/^[-/]/.test(x) && abbreviates(headOf(a), p)));
  if (prefix && !prefixUnseen && !shown.some((a, k) => fitsPrefix(t[k], a))) return false;
  if (contains && !unseen && !t.some((x) => contains.some((p) => x.includes(p)))) return false;
  if (m.params && !fitsParams(m.params, call.args, starts?.length ?? 0, m.built)) return false;
  if (m.single && !single(shownOf(call.args), starts?.length ?? 0)) return false;
  if (m.positional && single(shownOf(call.args), starts?.length ?? 0)) return false;
  if (m.fit && !fitsValues(m.fit, shownOf(call.args))) return false;
  return true;
}

/** No list and nothing positional: every argument after `starts` that isn't a parameter is the one value right after a parameter with no value after its colon. */
function single(shown: Arg[], skip: number): boolean {
  return shown.every((a, k) => k < skip || isParam(a) || (k > 0 && isParam(shown[k - 1]) && !inlineOf(shown[k - 1])));
}

/** What the parameter at `k` is given: the text after its colon, then each argument that isn't a parameter right after it (a list). */
function givenTo(shown: Arg[], k: number): string[] {
  const inline = inlineOf(shown[k]), out = inline ? [inline] : [];
  for (let j = k + 1; j < shown.length && !isParam(shown[j]); j++) out.push(shown[j].text);
  return out;
}

/** Every value given to a listed parameter matches its pattern in full. */
function fitsValues(fit: Record<string, string>, shown: Arg[]): boolean {
  return shown.every((a, k) => {
    if (!isParam(a)) return true;
    const pattern = Object.entries(fit).find(([p]) => abbreviates(headOf(a), fold(p)))?.[1];
    return pattern === undefined || givenTo(shown, k).every((v) => new RegExp(`^(?:${pattern})$`).test(fold(v)));
  });
}

/** A positive grammar for a rule that allows: nothing hidden but the one value right after a `built` parameter, and every switch after `starts` is listed, written in full. */
function fitsParams(params: string[], args: Arg[], skip: number, built?: string[]): boolean {
  const shown = shownOf(args), listed = params.map(fold);
  if (shown.some((a, k) => a.kind === "hidden" && !(built && k > 0 && isParam(shown[k - 1]) && built.includes(fold(shown[k - 1].text))))) return false;
  return shown.slice(skip).every((a) => {
    const x = fold(a.text);
    return !((x.startsWith("-") || x.startsWith("/")) && x.length > 1) || listed.includes(x.split(":")[0]);
  });
}

/** Null when the arguments fit the read form, else the argument that doesn't. A program gets text, so for `exe` a hidden argument could be any switch. */
function offForm(f: Form, args: Arg[], exe = false): string | null {
  const shown = shownOf(args), t = shown.map((a) => fold(a.text)), starts = (f.starts ?? []).map(fold);
  for (let k = 0; k < starts.length; k++) if (shown[k]?.kind === "hidden" || t[k] !== starts[k]) return shown[k]?.text || "its arguments";
  if (f.bare && shown.length > starts.length) return shown[starts.length].text || "an argument it can't see";
  if (f.has && !f.has.some((h) => t.includes(h))) return `no ${f.has[0]}`;
  if ((f.free || exe) && shown.some((a) => a.kind === "hidden")) return "an argument it can't see";
  if (f.free) return null;
  const params = f.params ?? [], prefix = f.prefix ?? [];
  for (const x of t.slice(starts.length)) {
    if (!((x.startsWith("-") || x.startsWith("/")) && x.length > 1)) continue;
    const head = x.split(":")[0];
    if (!params.includes(head) && !R.readParams.includes(head) && !prefix.some((p) => x.startsWith(p))) return x;
  }
  return null;
}

/** One argument a file, registry or service command acts on. */
export interface Target { text: string; place: string; kind: PlaceKind; hidden: boolean; literal: boolean }

const literalParam = (head: string) => R.paths.literal.includes(head) || (head.length > 1 && R.paths.literalPrefix.startsWith(head));

/** A plain name a command gives what it makes or renames, which Rig joins to the place it is in. */
interface Named { text: string; rename: boolean }

/** The arguments a command acts on: every argument that isn't a parameter or the value of one listed in `values`, or those at `at`; and the plain names it skipped. */
function targetsOf(call: Call, t: Targets): { targets: Target[]; named: Named[] } {
  const shown = shownOf(call.args).filter((a) => a.kind === "hidden" || !R.paths.constants.includes(fold(a.text)));
  const make = (a: Arg, literal: boolean): Target => {
    const hidden = a.kind === "hidden", place = hidden ? "" : placeOf(a.text);
    return { text: a.text, place, kind: hidden ? "name" : kindOf(place), hidden, literal };
  };
  if (t.at) return { targets: t.at.flatMap((k) => (shown[k] ? [make(shown[k], false)] : [])), named: [] };
  const values = t.values ?? [], names = t.names ?? [], renames = t.renames ?? [], out: Target[] = [], named: Named[] = [];
  const plainName = (x: Target) => !x.hidden && x.kind === "name" && !R.paths.wildcards.some((w) => x.text.includes(w)) && !(t.places && R.paths.programs.some((p) => x.place.endsWith(p)));
  for (let k = 0; k < shown.length; k++) {
    const a = shown[k];
    if (!isParam(a)) { out.push(make(a, false)); continue; }
    const head = headOf(a);
    const role = literalParam(head) ? "literal" : values.includes(head) || R.paths.values.includes(head) ? "value" : names.includes(head) || renames.includes(head) ? "name" : "path";
    const inline = inlineOf(a);
    const add = (x: Target) => {
      if (role === "literal" || (role === "name" && !plainName(x))) out.push(x);
      else if (role === "name") named.push({ text: x.place, rename: renames.includes(head) });
    };
    if (inline) { if (role === "path") out.push(make({ kind: "word", text: inline }, false)); else add(make({ kind: "word", text: inline }, role === "literal")); continue; }
    if (role === "path" || !shown[k + 1] || isParam(shown[k + 1])) continue;
    k++;
    add(make(shown[k], role === "literal"));
  }
  return { targets: out, named };
}

/** Matches a place against a read root, where * stands for one folder name. */
function underRoot(place: string, r: ReadRoot): boolean {
  const parts = r.root.split("\\").filter(Boolean), have = place.split("\\");
  if (have.length <= parts.length || !parts.every((p, k) => p === "*" || p === have[k])) return false;
  return !r.ends || r.ends.some((e) => place.endsWith(e));
}

/** What one change in a script acts on. `none`: something Rig can't name, so no touch can cover it. */
export interface Write { kind: "path" | "service" | "none"; places: string[] }

/** An undo command that only takes back the run's own command of one of `verbs` with the same `key` (the arguments after the verb, up to the app's id). */
export interface Undoes { name: string; verbs: string[]; key: string[] }
/** A command a script runs, by its rules name, with its written-out arguments folded. */
export interface Used { name: string; args: string[] }

/** `joined`: the places a command's plain names make, held to the text rules like the script itself. */
/** `item`: it acts on a whole file, folder or key (deletes, moves, renames, empties or makes it), not on a value in it. `loose`: places a cmdlet Rig doesn't know by name was given. */
/** `program`: a program Rig has no entry for, run by a plain name. */
/** `unknown`: a command Rig has no entry for, which runs only as the person. `only`: the other commands its script may hold. */
interface Judged { found: FoundCommand; admin: boolean; write?: Write; joined?: string[]; undoes?: Undoes; stop?: { words: string; why: Refusal }; item?: boolean; loose?: string[]; program?: boolean; unknown?: boolean; only?: string[]; installs?: boolean }
const NONE: Write = { kind: "none", places: [] };

/** Refuses what the targets of a file, registry or service command can't be, and says what it writes to. */
function checkTargets(t: Targets, entry: Entry, call: Call, use: ScriptUse, name: string): { stop: [string, string, Refusal] } | { write: Write; joined: string[] } {
  const { targets, named } = targetsOf(call, t), shown = targets.filter((x) => !x.hidden);
  const at = (x: Target) => `${name} ${x.text}`;
  if (t.kind === "service") return { write: targets.some((x) => x.hidden) ? NONE : { kind: "service", places: shown.map((x) => x.place) }, joined: [] };
  const wild = shown.find((x) => !x.literal && R.paths.wildcards.some((w) => x.text.includes(w)));
  if (wild) return { stop: ["wildcard", at(wild), "refused"] };
  const up = shown.find((x) => dots(x.place));
  if (up) return { stop: ["dots", at(up), "refused"] };
  if (use === "read") {
    if (entry.literal && call.piped) return { stop: ["piped-read", name, "notRead"] };
    const odd = shown.find((x) => !R.paths.readKinds.includes(x.kind));
    if (odd) return { stop: ["read-kind", at(odd), "notRead"] };
  } else if (t.write) {
    if (targets.some((x) => x.hidden)) return { stop: ["not-literal-change", name, "refused"] };
    const loose = shown.find((x) => x.kind === "relative" || x.kind === "name");
    if (loose) return { stop: ["relative", at(loose), "refused"] };
    if (!shown.some((x) => x.kind === "registry" || x.kind === "file" || x.kind === "drive")) return { stop: ["full-path", name, "refused"] };
    const stream = shown.find((x) => streamed(x.place));
    if (stream) return { stop: ["stream", at(stream), "refused"] };
  }
  if (t.content) {
    const outside = shown.find((x) => x.kind !== "file" || !R.paths.readRoots.some((r) => underRoot(x.place, r)));
    if (outside || !shown.length) return { stop: ["read-place", outside ? at(outside) : name, use === "read" ? "notRead" : "refused"] };
  }
  if (t.places && use !== "read") {
    const prog = shown.find((x) => programPlace(x.place));
    if (prog) return { stop: ["program-file", at(prog), "refused"] };
  }
  const places = shown.filter((x) => x.kind === "registry" || x.kind === "file").map((x) => x.place);
  // A plain name is made inside each place, or, for a rename, beside it; a copy or move can land inside the other place under its own last name.
  const leaf = (p: string) => p.slice(p.lastIndexOf("\\") + 1);
  const joined = [...named.flatMap((n) => places.map((p) => `${n.rename && p.includes("\\") ? p.slice(0, p.lastIndexOf("\\")) : p}\\${n.text}`)),
    ...(t.leaves ? places.flatMap((p) => places.filter((q) => q !== p).map((q) => `${p}\\${leaf(q)}`)) : [])];
  if (shown.some((x) => x.kind === "drive")) return { write: NONE, joined };
  return { write: { kind: "path", places: [...places, ...joined] }, joined };
}

/** The written-out values of a call whose place is a file or registry key. */
function fullPlaces(call: Call): string[] {
  const shown = shownOf(call.args);
  return shown.flatMap((a) => (!isParam(a) ? [a.text] : inlineOf(a) ? [inlineOf(a)!] : [])).map(placeOf).filter((p) => ["file", "registry"].includes(kindOf(p)));
}

/** A file place the way Windows opens it: no `.` parts, no dots or spaces at the end of a part, and no stream after a part's colon. */
function opened(place: string): string {
  if (kindOf(place) !== "file") return place;
  const [drive, ...rest] = place.split("\\");
  return [drive, ...rest.map((p) => p.split(":")[0].replace(/[. ]+$/, "")).filter((p) => p !== "" && p !== ".")].join("\\");
}

/** Whether `inner` is `outer` or inside it, where a * part of the rule's place (`own`, whichever side it is) stands for one folder name. */
function coversOwn(outer: string, inner: string, own: string): boolean {
  const a = outer.split("\\"), b = inner.split("\\"), wild = own.split("\\");
  return a.length <= b.length && a.every((part, k) => part === b[k] || wild[k] === "*");
}

/**
 * The never-list words for a change that acts on one of `neverPlaces` or a place that holds it, or (for one with `inside` or `within`) a place inside it.
 * With `within`, a place that holds it counts only when a command with targets acts on that whole place itself, not when it makes or puts something in it.
 */
function onNeverPlace(j: Pick<Judged, "write" | "loose" | "item" | "joined">): string | null {
  const written = (j.write?.kind === "path" ? j.write.places : []).map(opened), places = [...written, ...(j.loose ?? []).map(opened)];
  const filled = (j.joined ?? []).map(opened).map((q) => q.slice(0, q.lastIndexOf("\\")));
  return R.neverPlaces.find((g) => g.places.some((own) =>
    (g.within ? !!j.item && written.some((p) => coversOwn(p, own, own) && !filled.includes(p)) : places.some((p) => coversOwn(p, own, own) && (g.inside || j.item)))
    || ((g.inside || g.within) && places.some((p) => coversOwn(own, p, own)))))?.says ?? null;
}

/** Refuses what a command Rig doesn't know by name can't be given in a change: anything hidden, a place with `..`, a wildcard in a full path, and for a writer a program file. */
function checkUnlisted(call: Call, verb: string, name: string): [string, string] | null {
  const shown = shownOf(call.args);
  if (shown.some((a) => a.kind === "hidden")) return ["not-literal-change", name];
  const values = shown.flatMap((a) => (!isParam(a) ? [a.text] : inlineOf(a) ? [inlineOf(a)!] : []));
  const at = (v: string) => `${name} ${v}`;
  const up = values.find((v) => dots(placeOf(v)));
  if (up) return ["dots", at(up)];
  const full = (v: string) => ["file", "registry"].includes(kindOf(placeOf(v)));
  const wild = values.find((v) => full(v) && R.paths.wildcards.some((w) => v.includes(w)));
  if (wild) return ["wildcard", at(wild)];
  const stream = values.find((v) => streamed(placeOf(v)));
  if (stream) return ["stream", at(stream)];
  const prog = R.writerVerbs.includes(verb) ? values.find((v) => full(v) && programPlace(placeOf(v))) : undefined;
  return prog ? ["program-file", at(prog)] : null;
}

/** Whether a program's path is in a folder only administrators write: under a `roots.known` folder, and for a `roots.flat` one (Windows' own, which hold folders anyone may write to) straight in it or under one of `roots.inside`. */
function inKnownRoot(path: string): boolean {
  const root = R.roots.known.find((r) => path.startsWith(r));
  if (!root) return false;
  const rest = path.slice(root.length);
  return !R.roots.flat.includes(root) || !rest.includes("\\") || R.roots.inside.some((i) => rest.startsWith(i) && !rest.slice(i.length).includes("\\"));
}

function judge(call: Call, use: ScriptUse): Judged {
  const raw = fold(call.name);
  const pathed = raw.includes("\\") || raw.includes("/");
  let base = raw.slice(Math.max(raw.lastIndexOf("\\"), raw.lastIndexOf("/")) + 1);
  const typed = call.name.slice(call.name.length - base.length);
  const exe = R.exeSuffixes.some((x) => base.endsWith(x));
  if (exe) base = base.slice(0, -4);
  if (!pathed && !exe) base = R.aliases[base] ?? base;
  const entry = R.commands.find((e) => fold(e.name) === base && (e.exe || !(pathed || exe)));
  const name = entry?.name ?? (base === fold(typed) ? typed : base);
  const found = (says: string, tier: Tier): FoundCommand => ({ name, says, tier, script: use });
  const stop = (words: string, why: Refusal = "refused"): Judged => ({ found: found(words, 3), admin: false, stop: { words, why } });
  const construct = (key: string, detail = call.name, why: Refusal = "refused") => stop(`${R.constructs[key]} (${detail}).`, why);
  const pass = (o: Outcome, tier: Tier, write: Write = NONE): Judged =>
    ({ found: found(`${name}: ${o.says ?? entry?.says ?? ""}`, tier), admin: use !== "read" && (o.admin ?? entry?.admin ?? false), ...(tier > 0 ? { write } : {}) });

  const remote = !pathed && !exe && !entry?.exe && shownOf(call.args).some((a) => isParam(a) && !entry?.target?.includes(headOf(a)) && R.remote.params.some((p) => abbreviates(headOf(a), p)))
    ? stop(`Rig won't run ${name}: it ${R.remote.refused}.`) : null;

  if (base.includes(".")) return construct("script-file");
  if (pathed && (raw.includes("..") || !/^[a-z]:[\\/]/.test(raw))) return construct("path");
  // A program outside the folders only admins write may not be the one its name says, so it is never more than unknown.
  const elsewhere = pathed && !inKnownRoot(raw.replaceAll("/", "\\"));
  /** A command Rig doesn't know, in a change: tier 3, as the person, with every argument written out. */
  const unknown = (): Judged => {
    // A plain name could be a script, a function or a batch file of that name: a program is named with .exe, a cmdlet as Verb-Noun.
    if (!exe && (pathed || !/^[a-z]+-[a-z][a-z0-9]*$/.test(base))) return construct("unknown-name", name);
    const odd = checkUnlisted(call, "", name);
    if (odd) return construct(...odd);
    if (exe) {
      if (hostName(base)) return stop(`Rig won't run ${name}: it ${U.hosts.says}.`);
      // What another command hands it isn't on the card, and a program Rig doesn't know may take that as code.
      if (call.piped) return construct("piped-program", name);
      if (pathed && U.fetched.some((f) => placeOf(raw).includes(f))) return construct("fetched-program", name);
      const given = shownOf(call.args).map((a) => fold(a.text));
      const word = U.never.find((n) => n.args?.some((w) => given.some((g) => g.includes(w))));
      if (word) return stop(`Rig won't run ${name}: it ${word.says}.`, "never");
      const hid = hides(shownOf(call.args).map((a) => a.text));
      if (hid) return construct(hid[0], `${name} ${hid[1]}`);
    }
    return { found: found(`${name}: ${R.constructs["unknown-change"]}`, 3), admin: false, write: NONE, item: true, loose: fullPlaces(call), unknown: true, ...(pathed ? {} : { program: true }) };
  };
  if (!entry) {
    if (remote) return remote;
    if (use === "read") return construct("unknown-read", name, "notRead");
    const banned = R.unknownCommand.never.find((n) => n.contains.some((c) => base.includes(fold(c))));
    if (banned) return stop(`Rig won't run ${name}: it ${banned.says}.`, "never");
    if (pathed) return unknown();
    const dash = base.indexOf("-"), tier = dash > 0 && !exe ? R.verbs[base.slice(0, dash)] : undefined;
    if (tier === undefined) return unknown();
    const odd = checkUnlisted(call, base.slice(0, dash), name);
    if (odd) return construct(...odd);
    return { found: found(`${name}: ${R.verbSays[tier]}`, tier), admin: tier >= 2, ...(tier > 0 ? { write: NONE } : {}), item: true, loose: fullPlaces(call) };
  }
  if (entry.blocks && call.args.some((a) => a.kind === "word" || a.kind === "hidden")) return construct("member-by-name", name);
  const rule = entry.when?.find((w) => matches(w, call, use, !!(w.never || w.refused || w.tier === 3), !!entry.exe));
  const block = (o: Outcome) => (o.never ? stop(`Rig won't run ${name}: it ${o.never}.`, "never") : o.refused ? stop(`Rig won't run ${name}: it ${o.refused}.`) : null);
  if (rule && (rule.never || rule.refused)) return block(rule)!;
  if (remote) return remote;
  // A program Rig has rules for, run from a folder those rules don't cover: its name says nothing sure about what it is.
  if (elsewhere) return use === "read" ? construct("unknown-read", name, "notRead") : (entry.never ? block(entry)! : construct("known-elsewhere"));

  let write = NONE, joined: string[] = [];
  if (entry.targets) {
    const t = checkTargets(entry.targets, entry, call, use, name);
    // A place written oddly is still held to the hard blocks on places, so the card says the real reason.
    if ("stop" in t) return { ...construct(...t.stop), ...(t.stop[0] === "dots" ? { loose: fullPlaces(call), item: !!(rule?.item ?? entry.item) } : {}) };
    ({ write, joined } = t);
  }
  const item = !!(rule?.item ?? entry.item);
  const done = (j: Judged): Judged => ({ ...j, ...(joined.length ? { joined } : {}), ...(item ? { item } : {}) });

  const off = entry.read ? entry.read.map((f) => offForm(f, call.args, !!entry.exe)) : ["anything"];
  const reads = off.includes(null);
  if (use === "read") {
    if (!reads) return block(entry) ?? construct("not-read", entry.read ? `${name} with ${off[off.length - 1]}` : name, "notRead");
    if (entry.literal && call.args.some((a) => a.kind === "hidden")) return construct("not-literal", name, "notRead");
    return pass({ says: entry.says }, 0);
  }
  if (rule?.runs) {
    const off = startsLater(valuesFor(shownOf(call.args), rule.runs.map(fold)), !!entry.exe, valuesFor(shownOf(call.args), (rule.given ?? []).map(fold)));
    if (off) return construct("starts-later", off);
  }
  if (rule) {
    const j: Judged = { ...done(pass(rule, rule.tier ?? 2, write)), ...(rule.only ? { only: rule.only.map(fold) } : {}), ...(rule.expects?.length ? { installs: true } : {}) };
    const key = shownOf(call.args).slice(1, (rule.starts?.length ?? 0) + 1).map((a) => fold(a.text));
    return rule.undoes ? { ...j, undoes: { name, verbs: rule.undoes.map(fold), key } } : j;
  }
  if (reads) return done(pass({ says: entry.says }, 0));
  return block(entry) ?? done(pass(entry, entry.tier ?? 2, write));
}

/** Why a script with this find is refused, or null when it may stay. `reason` is what a change may do but must say. */
function judgeFind(f: Find, use: ScriptUse): { refuse?: string; why?: Refusal; reason?: string } | null {
  const words = (key = f.what, detail = f.detail) => `${R.constructs[key] ?? R.constructs.unreadable}${detail ? ` (${detail})` : ""}.`;
  if (f.what === "assigns") return null;
  if (f.what === "variable") return R.engine.includes(f.detail.replace(/^(global|script|local|private):/, "")) ? { refuse: words("engine", `$${f.detail}`), why: "refused" } : null;
  if (f.what === "static") return R.safeStatics.includes(f.detail) ? null : { refuse: words(), why: "refused" };
  if (R.always.includes(f.what)) return { refuse: words(), why: "refused" };
  if (use !== "read") {
    if (f.what === "type" && R.safeTypes.includes(f.detail)) return null;
    if (f.what === "method" && R.safeMethods.includes(f.detail)) return null;
    if (f.what === "member-assign") return { reason: words() };
    if (f.what === "redirect") {
      const place = placeOf(f.detail), at = `> ${f.detail}`;
      if (f.hidden) return { refuse: words("not-literal-change", ">"), why: "refused" };
      if (R.paths.wildcards.some((w) => f.detail.includes(w))) return { refuse: words("wildcard", at), why: "refused" };
      if (dots(place)) return { refuse: words("dots", at), why: "refused" };
      if (streamed(place)) return { refuse: words("stream", at), why: "refused" };
      if (programPlace(place)) return { refuse: words("program-file", at), why: "refused" };
      if (kindOf(place) !== "file") return { refuse: words("relative", at), why: "refused" };
      return { reason: words() };
    }
  }
  return { refuse: `Rig only looks with plain commands. ${words()}`, why: "notRead" };
}

/** The reason a general command gets when nothing about it is riskier than that. */
export const secondLook = "A general command, so it needs a second look before it runs.";

/** A program the script itself may have put in place, so not the program Rig looked up. */
function wroteProgram(calls: Call[], judged: Judged[], finds: Find[]): string | null {
  const redirected = finds.filter((f) => f.what === "redirect").map((f) => placeOf(f.detail));
  const changers = calls.flatMap((call, k) => (judged[k].found.tier > 0 ? [{ call, j: judged[k] }] : []));
  for (const [k, call] of calls.entries()) {
    // What the other changing commands write: their path-like arguments, and any redirect.
    const others = changers.filter(({ call: d }) => d !== call);
    const written = [...redirected, ...others.flatMap(({ call: d }) => shownOf(d.args).filter((a) => a.kind !== "hidden" && /[\\/]/.test(a.text)).map((a) => placeOf(a.text)))];
    const raw = fold(call.name);
    const base = raw.slice(Math.max(raw.lastIndexOf("\\"), raw.lastIndexOf("/")) + 1).replace(/\.(exe|com)$/, "");
    if (/[\\/]/.test(raw)) {
      const prog = placeOf(raw), folder = prog.slice(0, prog.lastIndexOf("\\"));
      // A change with no known target and a hidden argument could have written anywhere, this program included.
      const blind = others.some(({ call: d, j }) => j.write?.kind === "none" && d.args.some((a) => a.kind === "hidden"));
      if (blind || written.some((w) => w === prog || covers(w, folder) || covers(folder, w))) return call.name;
    } else if (judged[k].program || R.commands.some((e) => e.exe && fold(e.name) === base)) {
      // A bare program name runs from the system folder or the PATH, so writing a file of that name, or into the system folder, counts.
      if (written.includes(R.paths.system) || R.exeSuffixes.some((x) => written.some((w) => w.endsWith(`\\${base}${x}`)))) return call.name;
    }
  }
  return null;
}

/** The verdict on one script, with what each change in it writes to. */
export function inspectScript(script: string, use: ScriptUse): { verdict: Verdict; writes: Write[]; uses: Used[]; undoes: Undoes[]; person: boolean } {
  const refuse = (refused: string, why: Refusal = "refused", commands: FoundCommand[] = []) =>
    ({ verdict: { status: "refused", refused, why, commands, rulesVersion } as Refused, writes: [], uses: [], undoes: [], person: false });
  if (typeof script !== "string" || !script.trim()) return refuse(`${R.constructs.empty}.`);
  if (script.length > R.maxLength) return refuse(`${R.constructs["too-long"]}.`);
  if (DISGUISED.test(script)) return refuse(`${R.constructs.characters}.`);
  let parsed: ReturnType<typeof scan>;
  try {
    parsed = scan(script);
  } catch (e) {
    if (!(e instanceof Unreadable)) throw e;
    return refuse(`${R.constructs.unreadable}: it has ${e.message}.`);
  }
  const judged = parsed.calls.map((c) => judge(c, use));
  const commands = judged.map((j) => j.found);
  const joined = judged.flatMap((j) => j.joined ?? []);
  // A command's own hard block says why in its own words, so it goes before the text rules.
  const never = judged.find((j) => j.stop?.why === "never")?.stop!.words ?? [script, ...joined].map((x) => textOnNeverList(x, use)).find((x) => x)
    ?? (use === "read" ? null : [...judged, ...parsed.finds.filter((f) => f.what === "redirect" && !f.hidden).map((f) => ({ write: { kind: "path" as const, places: [placeOf(f.detail)] } }))].map(onNeverPlace).find((x) => x));
  if (never) return refuse(never.endsWith(".") ? never : `${never}.`, "never", commands);

  const assigned = parsed.finds.filter((f) => f.what === "assigns").map((f) => f.detail);
  const named = parsed.calls.flatMap((c) => c.args.filter((a) => a.kind === "word").map((a) => a.text));
  const reset = [...assigned, ...named].find(pinned);
  if (reset) return refuse(`${R.constructs.pinned} (${reset}).`, "refused", commands);

  // A value in a place Windows starts programs from by itself, like a Run key, names a program that runs out of sight later.
  if (use !== "read") {
    for (const [k, call] of parsed.calls.entries()) {
      const shown = shownOf(call.args), t = shown.map((a) => fold(a.text));
      const named = [...shown.filter((a) => a.kind !== "hidden").map((a) => a.text), ...(judged[k].joined ?? [])];
      const row = R.protectText.find((r) => r.runs && named.some((x) => fits(r, squash(x))));
      if (!row || judged[k].stop) continue;
      const listed = (list?: string[]) => !!list?.some((w) => { const [n, first] = w.split(" "); return fold(judged[k].found.name) === n && (!first || t[0] === first); });
      const values = valuesFor(shown, row.runs!);
      const native = R.commands.some((e) => e.exe && fold(e.name) === fold(judged[k].found.name));
      const blank = !!row.empty && values.length > 0 && values.every((v) => v.kind !== "hidden" && v.text === "");
      const off = blank && (listed(row.writers) || listed(row.makers)) ? null : listed(row.writers) || (listed(row.makers) && values.length) ? startsLater(values, native) : listed(row.makers) || listed(row.others) ? null : judged[k].found.name;
      if (off) return refuse(`${R.constructs["starts-later"]} (${off}).`, "refused", commands);
    }
  }

  // What goes on a card by itself: every other command in its script is one of those that build it, and nothing is set on what they built.
  for (const [k, j] of judged.entries()) {
    if (!j.only || j.stop) continue;
    const other = judged.find((o, n) => n !== k && fold(o.found.name) !== fold(j.found.name) && !j.only!.includes(fold(o.found.name)));
    const set = parsed.finds.find((f) => f.what === "member-assign");
    if (other || set) return refuse(`${R.constructs.only} (${j.found.name}${other ? `, with ${other.found.name}` : ""}).`, "refused", commands);
  }

  // An install and a command Rig doesn't know in one script would be download and run in one go.
  if (judged.some((j) => j.installs) && judged.some((j) => j.unknown)) return refuse(`${R.constructs["install-and-run"]}.`, "refused", commands);

  const reasons: string[] = [];
  for (const f of parsed.finds) {
    const j = judgeFind(f, use);
    if (j?.refuse) return refuse(j.refuse, j.why, commands);
    if (j?.reason && !reasons.includes(j.reason)) reasons.push(j.reason);
  }
  const stopped = judged.find((j) => j.stop);
  if (stopped) return refuse(stopped.stop!.words, stopped.stop!.why, commands);
  const wrote = use === "read" ? null : wroteProgram(parsed.calls, judged, parsed.finds);
  if (wrote) return refuse(`${R.constructs["wrote-program"]} (${wrote}).`, "refused", commands);

  const top = Math.max(0, ...commands.map((c) => c.tier)) as Tier;
  const lowers = use === "read" ? null : [script, ...joined].map(textLowersProtection).find((x) => x) ?? null;
  const tier = use === "read" ? 0 : lowers ? 3 : (Math.max(2, top) as Tier);
  for (const c of commands) if (c.tier === 3) reasons.push(`${c.says}. Rig can't promise to put this back.`);
  if (lowers) reasons.push(`${lowers}.`);
  if (use !== "read" && !reasons.length) reasons.push(secondLook);
  const writes = use === "read" ? [] : [...judged.flatMap((j) => (j.write ? [j.write] : [])),
    ...parsed.finds.filter((f) => f.what === "redirect").map((f): Write => ({ kind: "path", places: [placeOf(f.detail)] }))];
  // A command Rig doesn't know runs only as the person, so by itself the places its text names ask for no admin rights.
  const person = judged.some((j) => j.unknown), known = judged.some((j) => !j.unknown && j.found.tier > 0);
  const admin = use !== "read" && (judged.some((j) => j.admin) || ((!person || known) && [script, ...joined].some(textNeedsAdmin)));
  if (person && admin) return refuse(`${R.constructs["as-person"]}.`, "refused", commands);
  const allowed: Allowed = { status: "allowed", tier, admin, commands, reasons, rulesVersion };
  const uses = parsed.calls.map((c, k): Used => ({ name: judged[k].found.name, args: shownOf(c.args).map((a) => fold(a.text)) }));
  return { verdict: allowed, writes, uses, undoes: judged.flatMap((j) => (j.undoes ? [j.undoes] : [])), person };
}

/** The undo commands that don't take back a command the run itself has. */
export const unpaired = (undoes: Undoes[], uses: Used[]) =>
  undoes.filter((u) => !uses.some((c) => c.name === u.name && u.verbs.includes(c.args[0]) && u.key.every((x, k) => c.args[k + 1] === x)));

/**
 * The commands in a read that Windows answers fully only with admin rights (their rows say admin, like
 * Get-WindowsOptionalFeature or dism /online /get-features), or none when the script isn't a read. Reads run as the
 * person without them, so Ask offers to look again with admin rights, behind Windows' own prompt (adminRead.ts).
 */
export function readNeedsAdmin(script: string): FoundCommand[] {
  const v = checkScript(script, "read");
  if (v.status !== "allowed" || v.tier !== 0) return [];
  return v.commands.filter((c) => R.commands.find((e) => e.name === c.name)?.admin === true);
}

/** The verdict on one script. A read is tier 0 or refused; a change is tier 2 or 3 or refused. */
export function checkScript(script: string, use: ScriptUse): Verdict {
  return inspectScript(script, use).verdict;
}

/** A file named by its full local path, written the way Windows writes it: a drive letter, only \\ between parts, no . or .. part and
 * no part ending in a dot or a space (Windows drops those), no short names such as PROGRA~1, no wildcards, nothing on another computer. */
export const localFile = (text: string) =>
  /^[a-z]:\\/i.test(text) && !text.includes("\\\\") && !text.includes("/") && !/[*?[]/.test(text) && !/[a-z0-9]~\d/i.test(text) &&
  text.slice(3).split("\\").every((part, i, all) => (part === "" ? i === all.length - 1 : part !== "." && part !== ".." && !/[. ]$/.test(part)));

/** A program, script or shortcut by its name's ending, which Rig never writes. */
export const programFile = (text: string) => R.paths.programs.some((p) => placeOf(text).endsWith(p));

/** Characters from hex ranges as the rules write them. */
const charsOf = (ranges: string[]) => new RegExp(`[${ranges.map((r) => r.split("-").map((h) => `\\u${h.padStart(4, "0")}`).join("-")).join("")}]`);
const fileEditChars = { at: charsOf(R.fileEdit.at), iniValue: charsOf(R.fileEdit.iniValue), hidden: charsOf(R.fileEdit.hidden) };
/** Whether text holds a character a file edit refuses: in an `at` part, an INI value, or (`hidden`) any key or value. */
export const fileEditRefuses = (text: string, where: keyof typeof fileEditChars) => fileEditChars[where].test(text);

/** The formats a file edit may use on this file, by its name's ending, and every ending Rig edits. */
export function fileEditFormats(path: string): { formats: string[]; ends: string[] } {
  const name = placeOf(path).split("\\").pop() ?? "";
  const end = name.includes(".") ? name.slice(name.lastIndexOf(".")) : "";
  const formats = Object.entries(R.fileEdit.formats).filter(([, ends]) => ends.includes(end)).map(([f]) => f);
  return { formats, ends: [...new Set(Object.values(R.fileEdit.formats).flat())] };
}

/** The words of the file edit rule this path falls under: `never` refuses it, `tier3` makes it tier 3. */
export const fileEditPathRule = (path: string, list: "never" | "tier3") => R.fileEdit[list].find((r) => r.contains.some((c) => placeOf(path).includes(fold(c))))?.says ?? null;
