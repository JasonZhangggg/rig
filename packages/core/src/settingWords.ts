// What a command's registry value means to a person: its plain name and its value in words, where Rig knows them, and
// the value a command writes, where Rig can prove it. Rig only trusts a script it can write again itself, letter for
// letter: anything else in it, and the card says only what the script shows.

import type { Command, Touch } from "./change";
import { RECIPES, registryCommand, registryWord, serviceCommand, type Recipe, type RegistryType } from "./shorthand";
import { withoutOldGuard } from "./shorthands/policy";

interface Known { title: string; /** The kind of value Windows keeps it as: any other kind isn't this setting. */ type: RegistryType; words: Record<string, string>; /** The recipe's own reading of a value, like one bit of it. */ read?: (v: string) => string | undefined }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const ON_OFF = { "0": "Off", "1": "On" };

/** Values no recipe sets, that Ask is often asked about. */
const MORE: { key: string; name: string; known: Known }[] = [
  { key: "HKCU\\System\\GameConfigStore", name: "GameDVR_Enabled", known: { title: "Game recording", type: "dword", words: ON_OFF } },
  { key: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR", name: "AppCaptureEnabled", known: { title: "Game Bar capture", type: "dword", words: ON_OFF } },
  { key: "HKLM\\Software\\Policies\\Microsoft\\Windows\\GameDVR", name: "AllowGameDVR", known: { title: "Game recording for everyone", type: "dword", words: { "0": "Off", "1": "Allowed" } } },
];

const keyOf = (r: Recipe) => [
  ...(r.registry ?? []).map((v) => ({ v, key: v.key })),
  ...(r.policy ?? []).map((v) => ({ v, key: `${v.scope === "machine" ? "HKLM" : "HKCU"}\\Software\\Policies\\${v.key}` })),
];

function known(t: Touch): Known | null {
  if (t.kind !== "registry" || !t.value) return null;
  const mine = MORE.find((m) => same(m.key, t.key) && same(m.name, t.value!));
  if (mine) return mine.known;
  for (const r of RECIPES) {
    const at = keyOf(r), hit = at.find(({ v, key }) => same(key, t.key) && same(v.name, t.value!));
    // One of several values a recipe sets together isn't the whole setting, so it keeps its own name.
    if (!hit || (at.length > 1 && !hit.v.main) || r.service) continue;
    return { title: r.title, type: hit.v.type, words: hit.v.names ?? {}, read: (v) => { const w = registryWord(hit.v, v); return w === undefined ? undefined : r.labels?.[w] ?? cap(w); } };
  }
  return null;
}

/** A touch's plain name, when Rig has one: "Game recording" for GameDVR_Enabled. */
export const settingName = (t: Touch): string | null => known(t)?.title ?? null;

/** A value read at a touch, in words: "Off", "Not set", or the value itself where Rig has no word for it. */
export function settingValue(t: Touch, read: string | null): string {
  if (read === null || read === "") return t.kind === "registry" ? "Not set" : "Not there";
  const k = known(t);
  return k?.read?.(read) ?? k?.words[read] ?? read;
}

const SET = /^Set-ItemProperty -LiteralPath '(HKCU|HKLM):\\((?:[^']|'')+)' -Name '((?:[^']|'')+)' -Type (DWord|QWord|String|ExpandString) -Value (\d{1,20}|'(?:[^']|'')*')$/;
const TYPES: Record<string, RegistryType> = { DWord: "dword", QWord: "qword", String: "string", ExpandString: "expandString" };
const unquote = (s: string) => s.replaceAll("''", "'");

const START = /^Set-Service -Name '([A-Za-z0-9_.$-]+)' -StartupType (Automatic|Manual|Disabled)$/;

/**
 * What a command writes, by key and name, when the whole change script is Rig's own registry, policy or service
 * shorthand. Null when it holds anything Rig didn't write, since then what it ends up writing is only the script's to say.
 */
export function writtenValues(cmd: Command): { touch: Touch; to: string }[] | null {
  const run = withoutOldGuard(cmd.run);
  const start = START.exec(run);
  if (start) {
    const made = serviceCommand({ name: start[1], startType: start[2].toLowerCase() });
    return typeof made === "string" || made.run !== run ? null : [{ touch: made.touches[0], to: start[2] }];
  }
  const out: { touch: Touch; to: string }[] = [];
  const again: string[] = [];
  for (const line of run.split("\n")) {
    const m = SET.exec(line);
    if (!m) continue;
    const name = unquote(m[3]) === "(default)" ? "" : unquote(m[3]);
    const text = m[5].startsWith("'");
    const type = TYPES[m[4]];
    const made = registryCommand({ key: `${m[1]}\\${unquote(m[2])}`, name, type, value: text ? unquote(m[5].slice(1, -1)) : type === "qword" ? m[5] : Number(m[5]) });
    if (typeof made === "string") return null;
    const k = known(made.touches[0]);
    if (k && k.type !== type) return null;
    again.push(...made.run.split("\n"));
    out.push({ touch: made.touches[0], to: text ? unquote(m[5].slice(1, -1)) : m[5] });
  }
  return out.length && [...new Set(again)].join("\n") === run ? out : null;
}
