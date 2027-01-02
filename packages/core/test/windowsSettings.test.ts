// The Windows settings page's reads: every setting read at once by short read-only scripts, and each row's value now.
import { describe, expect, it } from "vitest";
import { RECIPES, STORE_APPS, settingApplies, type SettingsPC, checkScript, checkStep, parseSettingsRead, recipeOf, recipeWrites, settingGroups, settingNow, settingsReadScripts, SETTING_RECIPES, storeAppRows, storeAppStep, setRows, setWhy, copiedSet, recipeCommand, RECIPE_SETS, CLEAR_TEMP_STEP, clearTempShown, canonicalNative, nativeRows, windowsRead, readShown, settingStateWords, settingNowWords, recipeChangeWords, recipeValueWords, recipeSetting, settingChanged, settingUnsure, settingStepOf, type Command, type RecipeStep, type SettingsRead, type TouchChange } from "../src";
import vectors from "../src/rules/vectors.json";

const r = (id: string) => recipeOf(id)!;
const read = (id: string, values: (string | null)[]) => new Map([[id, values]]);

describe("reading every Windows setting", () => {
  it("lists every recipe but the repairs, under its group", () => {
    expect(SETTING_RECIPES.length).toBe(RECIPES.filter((x) => !x.repair).length);
    const groups = settingGroups(null, { kind: "tower" });
    expect(groups.flatMap((g) => g.rows).length).toBe(SETTING_RECIPES.length);
    expect(groups.map((g) => g.title)).toContain("Privacy and ads");
  });

  it("reads with short scripts that Rig rates a look, in only the three shapes the helper checks too", () => {
    const scripts = settingsReadScripts();
    expect(scripts.length).toBeGreaterThan(1);
    for (const s of scripts) {
      expect(s.length).toBeLessThanOrEqual(8000);
      expect(checkScript(s, "read")).toMatchObject({ status: "allowed", tier: 0, admin: false });
      for (const line of s.split("\n")) expect(line).toMatch(/^(Get-ItemProperty -LiteralPath '(HKLM|HKCU):\\[^']+' -Name '[^']+' -ErrorAction SilentlyContinue \| Select-Object -ExpandProperty '[^']+' \| ForEach-Object \{ 'o?\d+=' \+ \$_ \}|Get-Service -Name '[A-Za-z]+' -ErrorAction SilentlyContinue \| ForEach-Object \{ '\d+=' \+ \$_\.StartType \}|Get-AppxPackage -Name '[A-Za-z0-9.]+' \| Select-Object -First 1 -ExpandProperty Version \| ForEach-Object \{ 'a\d+=' \+ \$_ \})$/);
    }
    expect(vectors.some((v) => "script" in v && !!v.script?.includes("Select-Object -ExpandProperty 'HibernateEnabled' | ForEach-Object { '0=' + $_ }") && !!v.script?.includes("Get-AppxPackage -Name 'Microsoft.BingNews'"))).toBe(true);
  });

  it("gives each recipe its places back by number, tells an empty value from a missing one, and reads a dword as unsigned", () => {
    const lines = settingsReadScripts().join("\n").split("\n");
    const at = (id: string) => SETTING_RECIPES.slice(0, SETTING_RECIPES.findIndex((x) => x.id === id)).reduce((n, x) => n + windowsRead(x).length, 0);
    const ctx = at("classicContextMenu"), svc = at("svchostGrouping");
    expect(lines[ctx]).toContain("'(default)'");
    const got = parseSettingsRead([`${ctx}=`, `${svc}=-1`].join("\r\n"));
    expect(got.get("classicContextMenu")).toEqual([""]);
    expect(got.get("svchostGrouping")).toEqual(["4294967295"]);
    expect(got.get("fileExtensions")).toEqual([null]);
  });

  it("leaves a script's settings unread when it ran out of time or printed only an error, but not when it printed nothing", () => {
    const scripts = settingsReadScripts();
    const ids = (i: number) => { const nums = [...scripts[i].matchAll(/'(\d+)='/g)].map((m) => Number(m[1])); let n = 0; const out: string[] = []; for (const r of SETTING_RECIPES) { const k = windowsRead(r).length; if (nums.includes(n) && nums.includes(n + k - 1)) out.push(r.id); n += k; } return out; };
    const printed = scripts.map((): string | null => "");
    printed[0] = "Import-Module : The specified module was not loaded.";
    printed[1] = "The read didn't finish in 20 seconds, so Rig stopped it.";
    printed[scripts.length - 1] = null;
    const got = parseSettingsRead(printed);
    for (const id of [...ids(0), ...ids(1)]) expect(got.has(id)).toBe(false);
    for (const id of ids(2)) expect(got.get(id)?.every((v) => v === null)).toBe(true);
    expect(settingNow(recipeOf(ids(1)[0])!, got.get(ids(1)[0]))).toEqual({ kind: "unread" });
    expect(storeAppRows(got).some((a) => a.installed === undefined)).toBe(true);
  });
});

describe("what a setting is now", () => {
  it("names the recipe's value when every place matches it", () => {
    expect(settingNow(r("fileExtensions"), ["0"])).toEqual({ kind: "value", value: "show" });
    expect(settingNow(r("hibernation"), recipeWrites({ kind: "recipe", id: "hibernation", params: { state: "off" } }))).toEqual({ kind: "value", value: "off" });
    expect(settingNow(r("menuDelay"), ["200"])).toEqual({ kind: "value", value: 200 });
  });
  it("says Windows' own setting applies when nothing is set, and set another way when only part is", () => {
    expect(settingNow(r("fileExtensions"), [null])).toEqual({ kind: "windows" });
    const edge = recipeWrites({ kind: "recipe", id: "edgeExtras", params: { state: "off" } });
    expect(settingNow(r("edgeExtras"), edge.map((v, i) => (i === 0 ? null : v)))).toEqual({ kind: "other", is: "Partly off" });
    expect(settingNow(r("fileExtensions"), ["7"])).toEqual({ kind: "other" });
  });
  it("reads a service that's there as a value, and one that isn't as missing", () => {
    expect(settingNow(r("sysMain"), ["Automatic"])).toEqual({ kind: "value", value: "on" });
    expect(settingNow(r("sysMain"), ["Manual"])).toEqual({ kind: "other", is: "Manual" });
    expect(settingNow(r("sysMain"), [null])).toEqual({ kind: "absent" });
    expect(settingNow(r("locationTracking"), windowsRead(r("locationTracking")))).toEqual({ kind: "value", value: "on" });
  });
  it("labels only values the recipe has", () => {
    for (const x of SETTING_RECIPES) for (const v of Object.keys(x.labels ?? {})) expect(Object.values(x.params).flatMap((p) => ("values" in p ? p.values : [])), x.id).toContain(v);
  });
  it("hasn't read anything before the read", () => {
    expect(settingGroups(null, { kind: "tower" })[0].rows[0].now).toEqual({ kind: "unread" });
  });
});

describe("what Windows and other apps leave behind", () => {
  const words = (id: string, values: (string | null)[]) => settingStateWords(r(id), settingNow(r(id), values));
  const changed = (id: string, values: (string | null)[]) => settingChanged(r(id), settingNow(r(id), values));

  // Tips with one of its four values missing said "Partly on, set outside Rig" and counted as changed.
  it("takes a missing value for what Windows does without it", () => {
    expect(words("windowsSuggestions", ["1", "1", null, "1"])).toBe("On");
    expect(changed("windowsSuggestions", ["1", "1", null, "1"])).toBe(false);
    expect(words("locationTracking", ["Allow", null, "Manual"])).toBe("On");
    expect(changed("locationTracking", ["Allow", null, "Manual"])).toBe(false);
    // Partly turned off is still said, and still counts.
    expect(words("windowsSuggestions", ["0", "0", null, null])).toBe("Partly off, set outside Rig");
    expect(changed("windowsSuggestions", ["0", "0", null, null])).toBe(true);
  });

  // They read "2147483648, set outside Rig" and "58".
  it("reads Num Lock and Sticky Keys by the bit that says it", () => {
    for (const [v, is] of [["0", "Off"], ["2", "On"], ["2147483648", "Off"], ["2147483650", "On"]]) expect(words("numLock", [v]), v).toBe(is);
    expect(changed("numLock", ["2147483648"])).toBe(false);
    for (const [v, is] of [["510", "On"], ["506", "Off"], ["58", "Off"], ["62", "On"]]) expect(words("stickyKeysShortcut", [v]), v).toBe(is);
    expect(recipeSetting({ kind: "recipe", id: "numLock", params: { state: "on" } }, "2147483648")?.now).toBe("Off");
  });

  it("never shows a bare number for a value it has no word for", () => {
    expect(words("taskbarSearch", ["5"])).toBe("Icon and label, set outside Rig");
    expect(words("taskbarSearch", ["4"])).toBe("Icon");
    for (const rec of SETTING_RECIPES) {
      if ("min" in Object.values(rec.params)[0] || !(rec.registry || rec.policy)) continue;
      expect(settingStateWords(rec, settingNow(rec, windowsRead(rec).map(() => "987654"))), rec.id).not.toMatch(/987654/);
      expect(recipeSetting({ kind: "recipe", id: rec.id, params: { [Object.keys(rec.params)[0]]: (Object.values(rec.params)[0] as { values: string[] }).values[0] } } as RecipeStep, "987654")?.now ?? "", rec.id).not.toMatch(/987654/);
    }
  });

  // Windows writes these values itself on every PC, so a fresh one said several settings were changed.
  it("doesn't count what Windows writes itself as changed", () => {
    expect(changed("menuDelay", ["400"])).toBe(false);
    expect(changed("menuDelay", ["200"])).toBe(true);
    expect(changed("mouseAcceleration", ["1", "6", "10"])).toBe(false);
    expect(changed("mouseAcceleration", ["0", "0", "0"])).toBe(true);
    expect(changed("fastStartup", ["1"])).toBe(false);
    // Search on the taskbar comes one way or another by the version of Windows, so Rig says neither.
    const now = settingNow(r("taskbarSearch"), ["1"]);
    expect(settingChanged(r("taskbarSearch"), now)).toBe(false);
    expect(settingUnsure(r("taskbarSearch"), now)).toBe(true);
    expect(settingUnsure(r("menuDelay"), settingNow(r("menuDelay"), ["400"]))).toBe(false);
    // A policy is never there on its own.
    expect(changed("edgeStartupBoost", ["0"])).toBe(true);
  });
});

// Rig read and wrote HibernateEnabled under Session Manager\\Power, which Windows doesn't look at: with hibernation off the
// row said "On", and Turn off changed nothing while Rig said it was off.
describe("hibernation", () => {
  const off = { kind: "recipe" as const, id: "hibernation", params: { state: "off" } };
  const place = "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Power";
  const printed = (values: Record<string, string>) => {
    const lines = settingsReadScripts().join("\n").split("\n");
    return Object.entries(values).map(([at, v]) => `${/'(o?\d+)='/.exec(lines.find((l) => l.includes(at))!)![1]}=${v}`).join("\n");
  };
  const row = (id: string, values: Record<string, string>) => {
    const x = settingGroups(parseSettingsRead(printed(values)), { kind: "tower" }).flatMap((g) => g.rows).find((y) => y.recipe.id === id)!;
    return settingStateWords(x.recipe, x.now);
  };

  it("is read where Windows keeps it", () => {
    expect(row("hibernation", { [`'${place}' -Name 'HibernateEnabled'`]: "0" })).toBe("Off");
    expect(row("hibernation", { [`'${place}' -Name 'HibernateEnabled'`]: "1" })).toBe("On");
    // Never turned on or off by hand: Windows' own default beside it says.
    expect(row("hibernation", { [`'${place}' -Name 'HibernateEnabledDefault'`]: "0" })).toMatch(/^Off/);
    expect(row("hibernation", { [`'${place}' -Name 'HibernateEnabledDefault'`]: "1" })).toBe("On");
  });

  it("is changed by Windows' own command, read back, and undone the same way", () => {
    for (const [state, back, value] of [["off", "on", 0], ["on", "off", 1]] as const) {
      const step = { ...off, params: { state } };
      const cmd = recipeCommand(step) as Command;
      expect(cmd.run).toContain(`powercfg /hibernate ${state}\n`);
      expect(cmd.run).not.toMatch(/Set-ItemProperty|New-Item/);
      // It stops with an error, so Rig never says it's done when Windows says otherwise.
      expect(cmd.run.split("\n").at(-1)).toMatch(new RegExp(`^if \\(\\$now -ne ${value}\\) \\{ throw `));
      expect(cmd.undo).toContain(`powercfg /hibernate ${back}\n`);
      expect(checkStep(step)).toMatchObject({ status: "allowed", tier: 2, admin: true });
    }
  });

  it("words the change once Windows shows it", () => {
    const at = { touch: { kind: "registry" as const, key: place.replace(":", ""), value: "HibernateEnabled" } };
    const file = { touch: { kind: "other" as const, name: "Hibernation file (hiberfil.sys)" }, before: null, after: null };
    expect(recipeChangeWords(off, [{ ...at, before: "1", after: "0" }, file])).toEqual({ name: "Hibernation", before: "On", after: "Off" });
    expect(recipeChangeWords(off, [{ ...at, before: "1", after: "1" }, file])).toBeNull();
  });

  it("says fast startup is off with it, whatever its own switch says", () => {
    const fast = "-Name 'HiberbootEnabled'", hib = `'${place}' -Name 'HibernateEnabled'`;
    expect(row("fastStartup", { [fast]: "1", [hib]: "1" })).toBe("On");
    expect(row("fastStartup", { [fast]: "1", [hib]: "0" })).toBe("Off while hibernation is off");
    expect(row("fastStartup", { [fast]: "0", [hib]: "0" })).toBe("Off");
  });

  // A change 0.3.12 made there isn't Windows' hibernation, so it isn't worded, copied to another PC or made again as if it was.
  it("leaves an old change as the plain command it was", () => {
    const old = "Set-ItemProperty -LiteralPath 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power' -Name 'HibernateEnabled' -Type DWord -Value 0";
    expect(settingStepOf({ kind: "command", cmd: { does: "x", read: "x", run: old, touches: [] } })).toBeUndefined();
    expect(settingStepOf({ kind: "command", cmd: recipeCommand(off) as Command })).toEqual(off);
  });
});

// Windows reads VerboseStatus only from Policies\\System, the key with User Account Control's settings, which Rig's rules
// guard. The row wrote it somewhere Windows doesn't look and then said "On".
it("doesn't offer detailed sign-in messages, which it can't turn on", () => {
  expect(recipeOf("signInDetails")).toBeUndefined();
  expect(settingsReadScripts().join("\n")).not.toMatch(/VerboseStatus/);
});

describe("the page's rows", () => {
  it("say why a change doesn't suit this PC and what it costs", () => {
    const row = (pc: { kind: "tower" | "laptop" }, id: string) => settingGroups(read(id, [null]), pc).flatMap((g) => g.rows).find((x) => x.recipe.id === id)!;
    expect(row({ kind: "laptop" }, "hibernation").misfit).toBe("Not for laptops");
    expect(row({ kind: "tower" }, "hibernation").misfit).toBeNull();
    expect(row({ kind: "tower" }, "hibernation").caution).toMatch(/^Turns off fast startup/);
    expect(row({ kind: "tower" }, "fileExtensions").caution).toBeUndefined();
  });
  // Every PC listed laptop-only settings, Recall and policies its Windows ignores, each with a Change button.
  it("leave out what can't do anything on this PC, unless it's set and could be put back", () => {
    const rows = (pc: SettingsPC, from = read("hibernation", [null])) => settingGroups(from, pc).flatMap((g) => g.rows).filter(settingApplies).map((x) => x.recipe.id);
    const old: SettingsPC = { kind: "tower", memoryGb: 16, os: "Windows 11 Pro", cpu: "Intel Core i7-9700" };
    for (const id of ["batteryPercent", "s3Sleep", "svchostGrouping", "consumerFeatures", "lockScreen", "recall"]) expect(rows(old), id).not.toContain(id);
    expect(rows(old)).toContain("hibernation");
    expect(rows({ ...old, os: "Windows 11 Enterprise" })).toContain("lockScreen");
    // A processor Rig doesn't know may be a Copilot+ one.
    expect(rows({ ...old, cpu: "Snapdragon X Elite" })).toContain("recall");
    expect(rows(old, read("lockScreen", ["1"]))).toContain("lockScreen");
    // A search still finds it, with why.
    expect(settingGroups(null, old, "battery percentage")[0].rows[0].misfit).toBe("Only for laptops");
    // Nor does a set count it as still to change.
    expect(setRows(null, old).find((x) => x.set.id === "usual")!.todo.map((x) => x.id)).not.toContain("consumerFeatures");
  });
  it("leave out the policies a work or school decides on a PC it manages, and lock them both ways", () => {
    const pc: SettingsPC = { kind: "tower", os: "Windows 11 Enterprise", managed: true };
    const rows = settingGroups(null, pc).flatMap((g) => g.rows);
    const shown = rows.filter(settingApplies).map((x) => x.recipe.id);
    for (const x of SETTING_RECIPES) expect(shown.includes(x.id) && !!x.policy, x.id).toBe(false);
    expect(shown).toContain("fileExtensions");
    expect(rows.find((x) => x.recipe.id === "widgets")).toMatchObject({ misfit: "Your work or school decides it", locked: true });
    expect(setRows(null, pc).find((x) => x.set.id === "backgroundApps")!.todo).toEqual([]);
    expect(settingGroups(null, { ...pc, managed: false }).flatMap((g) => g.rows).find((x) => x.recipe.id === "widgets")).toMatchObject({ misfit: null, locked: false });
  });
  it("leave out what only Windows 11 has on Windows 10", () => {
    const rows = (os: string) => settingGroups(null, { kind: "tower", os }).flatMap((g) => g.rows).filter(settingApplies).map((x) => x.recipe.id);
    for (const id of ["taskbarAlignment", "widgets", "endTaskOnTaskbar", "classicContextMenu", "startLayout"]) {
      expect(rows("Windows 10 Pro"), id).not.toContain(id);
      expect(rows("Windows 11 Pro"), id).toContain(id);
    }
    expect(rows("Windows 10 Pro")).toContain("fileExtensions");
    expect(settingGroups(null, { kind: "tower", os: "Windows 10 Home" }, "taskbar alignment")[0].rows[0].misfit).toBe("Only Windows 11 has it");
  });
  // TRIM's and Hibernation's lines read "read DisableDeleteNotification first, and offer on only when it's off".
  it("never show the person what's written for the chat", () => {
    for (const x of SETTING_RECIPES) expect(x.when, x.id).not.toMatch(/\bread \S+ (first|before)|\boffer (it|on|off)\b|before saying|before proposing/i);
    expect(r("trim").modelNote).toMatch(/read DisableDeleteNotification first/);
    expect(r("hibernation").modelNote).toMatch(/size before saying how much it frees/);
  });
  it("keep the ones whose words hold everything searched for", () => {
    const ids = settingGroups(null, { kind: "tower" }, "edge").flatMap((g) => g.rows.map((x) => x.recipe.id));
    expect(ids).toContain("edgeExtras");
    expect(ids).not.toContain("fileExtensions");
    expect(settingGroups(null, { kind: "tower" }, "privacy").map((g) => g.group)).toEqual(["privacy"]);
    expect(settingGroups(null, { kind: "tower" }, "zzzz")).toEqual([]);
  });
});

describe("Store apps on the Windows settings page", () => {
  it("knows each app by its package and a Store id, once each, and leaves out the retired ones and the Store itself", () => {
    expect(new Set(STORE_APPS.map((a) => a.package)).size).toBe(STORE_APPS.length);
    expect(new Set(STORE_APPS.map((a) => a.store)).size).toBe(STORE_APPS.length);
    for (const a of STORE_APPS) expect(a.store).toMatch(/^[A-Z0-9]{12,14}$/);
    const titles = STORE_APPS.map((a) => a.title).join(" ");
    for (const gone of ["Skype", "Cortana", "People", "3D Viewer", "Dev Home", "Microsoft Store"]) expect(titles).not.toContain(gone);
  });

  it("tells an installed app from one that isn't, and says nothing before the read", () => {
    const at = STORE_APPS.findIndex((a) => a.package === "Microsoft.BingWeather");
    const got = parseSettingsRead(`a${at}=4.53.52331.0\r\n0=1`);
    const rows = storeAppRows(got);
    expect(rows.find((x) => x.app.package === "Microsoft.BingWeather")!.installed).toBe("4.53.52331.0");
    expect(rows.find((x) => x.app.package === "Microsoft.BingNews")!.installed).toBeNull();
    expect(storeAppRows(null).every((x) => x.installed === undefined)).toBe(true);
    expect(storeAppRows(null, "weather").map((x) => x.app.title)).toEqual(["MSN Weather"]);
    expect(storeAppRows(null, "store apps").length).toBe(STORE_APPS.length);
  });

  it("removes one with the Store uninstall at Rig's strongest check, with an undo that installs it again", () => {
    const step = storeAppStep(STORE_APPS.find((a) => a.package === "Clipchamp.Clipchamp")!);
    expect(step.kind === "command" && step.cmd.does).toMatch(/^Uninstalls Microsoft Clipchamp \(9P1J8S7CCWWT\) from the Microsoft Store/);
    expect(step.kind === "command" && step.cmd.undo).toContain("winget install --exact --source msstore --id '9P1J8S7CCWWT'");
    expect(checkStep(step)).toMatchObject({ status: "allowed", tier: 3 });
  });
});

describe("sets on the Windows settings page", () => {
  it("leaves out the steps already set and the ones not meant for this computer, and says how many", () => {
    const usual = RECIPE_SETS.find((x) => x.id === "usual")!;
    const at = (id: string) => SETTING_RECIPES.slice(0, SETTING_RECIPES.findIndex((x) => x.id === id)).reduce((n, x) => n + windowsRead(x).length, 0);
    // Activity history already off: every one of its values written as the step writes them.
    const writes = recipeWrites({ kind: "recipe", id: "activityHistory", params: { state: "off" } });
    const printed = writes.map((v, i) => (v === null ? "" : `${at("activityHistory") + i}=${v}`)).filter(Boolean).join("\n");
    const row = setRows(parseSettingsRead(printed), { kind: "tower" }).find((x) => x.set.id === "usual")!;
    expect(row.made).toBe(1);
    expect(row.todo.map((s) => s.id)).not.toContain("activityHistory");
    expect(row.todo.length + row.made + row.unfit).toBe(usual.steps.length);
    expect(setRows(null, { kind: "tower" }).find((x) => x.set.id === "usual")!.todo).toHaveLength(usual.steps.length);
    expect(setWhy(usual)).toBe("You chose “The usual changes” on the Windows settings page.");
  });
});

describe("settings from another computer", () => {
  const made = (id: string, params: Record<string, string | number>, at: string, status: "applied" | "undone" = "applied") =>
    ({ id: at, at, title: "x", status, why: "x", tier: 2, applied: [{ step: { kind: "command", cmd: recipeCommand({ kind: "recipe", id, params }) }, undo: { kind: "command" }, rows: [] }] }) as never;

  it("reads Rig's settings back from Changes, newest first and one each, leaving out what was undone and anything else", () => {
    const other = { id: "a", name: "Atlas" };
    const set = copiedSet(other, [
      made("fileExtensions", { state: "show" }, "2026-12-01"),
      made("fileExtensions", { state: "hide" }, "2026-12-02"),
      made("darkMode", { state: "dark" }, "2026-12-03", "undone"),
      made("menuDelay", { ms: 200 }, "2026-12-04"),
      { id: "c", at: "2026-12-05", title: "x", status: "applied", why: "x", tier: 2, applied: [{ step: { kind: "command", cmd: { does: "x", read: "x", run: "Get-Date", touches: [] } }, undo: { kind: "command" }, rows: [] }] } as never,
    ])!;
    expect(set.title).toBe("Your settings from Atlas");
    expect(set.steps).toEqual([{ id: "menuDelay", params: { ms: 200 } }, { id: "fileExtensions", params: { state: "hide" } }]);
    expect(copiedSet(other, [])).toBeNull();
  });
});

describe("the temp files cleaner", () => {
  it("is a tier 3 native step with no place of its own to send, and shows before and after as the helper reads them", () => {
    expect(checkStep(CLEAR_TEMP_STEP)).toMatchObject({ status: "allowed", tier: 3 });
    expect(canonicalNative({ name: "clearTemp", path: "C:\\Windows" })).toEqual({ name: "clearTemp" });
    expect(nativeRows({ name: "clearTemp" }, "2.31 GB in 9 files from before Dec 12", "Nothing from before Dec 12")).toEqual([["Your temp files", "2.31 GB in 9 files from before Dec 12", "Nothing from before Dec 12"]]);
    expect(nativeRows({ name: "clearTemp" })).toEqual([["Your temp files", "As it is now", "Deleted"]]);
  });

  it("is found by searching for what it does", () => {
    for (const q of ["", "temp", "temporary files", "clean up", "junk"]) expect(clearTempShown(q)).toBe(true);
    for (const q of ["dark mode", "copilot"]) expect(clearTempShown(q)).toBe(false);
  });
});

describe("what the page and its dialog say", () => {
  const winPS = [
    "Get-ItemPropertyValue : Property HideFileExt does not exist at path",
    "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced.",
    "At C:\\Users\\sam\\AppData\\Local\\Temp\\rig\\a1-read.ps1:2 char:1",
    "+ Get-ItemPropertyValue -LiteralPath 'HKCU:\\Software\\Microsoft\\Windows\\Cu ...",
    "+ ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~",
    "    + CategoryInfo          : InvalidArgument: (HideFileExt:String) [Get-ItemPropertyValue], PSArgumentException",
    "    + FullyQualifiedErrorId : System.Management.Automation.PSArgumentException,Microsoft.PowerShell.Commands.GetItemPropertyValueCommand",
    " ",
  ].join("\r\n");

  it("says Not there for a value, key or service that isn't there, never PowerShell's error", () => {
    expect(readShown(winPS)).toEqual({ absent: true, text: "Not there" });
    const key = "Get-ItemPropertyValue : Cannot find path 'HKCU:\\Software\\Policies\\Microsoft\\Windows\\WindowsCopilot' because it does not exist.\nAt line:1 char:1\n+ Get-ItemPropertyValue -LiteralPath 'HKCU:\\Software\\Policies\\Micros ...\n    + CategoryInfo          : ObjectNotFound: (HKCU:\\Software\\...WindowsCopilot:String) [Get-ItemPropertyValue], ItemNotFoundException";
    expect(readShown(key)).toEqual({ absent: true, text: "Not there" });
    expect(readShown("Get-Service: Cannot find any service with service name 'SysMain'.")).toEqual({ absent: true, text: "Not there" });
  });

  it("keeps what was read, names each one that's missing, and keeps a real failure short and readable", () => {
    const mixed = readShown(`1\n${winPS}`);
    expect(mixed).toEqual({ absent: false, text: "1\nHideFileExt: Not there" });
    const denied = readShown("Get-Service : Access is denied\nAt line:1 char:1\n+ Get-Service -Name 'WSearch'\n    + CategoryInfo          : PermissionDenied: (:) [Get-Service], InvalidOperationException");
    expect(denied).toEqual({ absent: false, text: "Couldn't read this: Access is denied" });
    expect(readShown("ShowSecondsInSystemClock : 0").text).toBe("ShowSecondsInSystemClock : 0");
    expect(readShown("Wi-Fi : On").text).toBe("Wi-Fi : On");
    expect(readShown("").text).toBe("");
  });

  it("puts each row's state in a word or two: the value, what Windows comes with, who decides, or set outside Rig, never 'now'", () => {
    const words = (id: string, values: (string | null)[]) => settingStateWords(r(id), settingNow(r(id), values), "laptop");
    // It said only "Windows default" on 63 rows, which didn't say whether a setting was on or off.
    expect(words("fileExtensions", [null])).toBe("Hidden");
    expect(words("transparency", [null])).toBe("On");
    expect(words("classicContextMenu", [null])).toBe("Short menu");
    expect(words("ipv6Preference", [null])).toBe("On");
    expect(words("menuDelay", [null])).toBe("400 ms");
    // Only where Rig can't know: a default that differs between PCs, or a browser's own switch.
    expect(words("copilot", [null])).toBe("Windows decides");
    expect(words("edgeStartupBoost", [null])).toBe("Edge decides");
    expect(words("fileExtensions", ["0"])).toBe("Shown");
    expect(words("hibernation", windowsRead(r("hibernation")))).toBe("On");
    const sys = r("sysMain");
    expect(settingStateWords(sys, settingNow(sys, [null]), "laptop")).toBe("Not on this laptop");
    expect(settingStateWords(sys, { kind: "other" })).toBe("Set outside Rig");
    for (const rec of SETTING_RECIPES) for (const now of [{ kind: "windows" as const }, { kind: "other" as const }]) expect(settingStateWords(rec, now)).not.toMatch(/\bnow\b/i);
  });

  // A PC with location turned off in Windows' Settings said only "Set outside Rig", and Feedback set to Never there said
  // "Windows default".
  it("shows the value of a setting made in Windows or by another app", () => {
    // Location's switch in Settings writes Deny and leaves the maps updates and the service alone.
    const location = r("locationTracking"), off = settingNow(location, ["Deny", null, "Manual"]);
    expect(settingStateWords(location, off)).toBe("Off, set outside Rig");
    expect(settingNowWords(location, off)).toBe("Off, set outside Rig");
    expect(settingStateWords(r("darkMode"), settingNow(r("darkMode"), ["0", "1"]))).toBe("Mixed, set outside Rig");

    const at = SETTING_RECIPES.findIndex((x) => x.id === "feedbackPrompts");
    const rows = (printed: string) => settingGroups(parseSettingsRead(printed), { kind: "tower" }).flatMap((g) => g.rows).find((x) => x.recipe.id === "feedbackPrompts")!;
    expect(settingStateWords(r("feedbackPrompts"), rows(`o${at}=0`).now)).toBe("Off, set in Windows");
    expect(settingStateWords(r("feedbackPrompts"), rows(`o${at}=1`).now)).toBe("On, set in Windows");
    expect(settingStateWords(r("feedbackPrompts"), rows("").now)).toBe("Windows decides");
    // Rig's policy wins over the person's own switch, as it does in Windows.
    const place = SETTING_RECIPES.slice(0, at).reduce((n, x) => n + windowsRead(x).length, 0);
    expect(rows(`${place}=1\no${at}=1`).now).toEqual({ kind: "value", value: "off" });
    // It's already the way a set wants it, so the set doesn't list it.
    const set = RECIPE_SETS.find((x) => x.steps.some((y) => y.id === "feedbackPrompts"))!;
    const todo = (printed: string) => setRows(parseSettingsRead(printed), { kind: "tower" }).find((x) => x.set.id === set.id)!.todo.map((x) => x.id);
    expect(todo("")).toContain("feedbackPrompts");
    expect(todo(`o${at}=0`)).not.toContain("feedbackPrompts");
  });

  // Game Bar recording is set for the person's own account. An earlier Rig, or someone else, may have turned it off for
  // everyone with a policy, which Windows follows whatever the account says.
  it("says whether Game Bar records for this person, and never On while it's off for everyone here", () => {
    const game = r("gameRecording");
    const lines = settingsReadScripts().join("\n").split("\n");
    const printed = (o: { capture?: string; dvr?: string; policy?: string }) => lines.flatMap((l) => {
      const is = l.includes("'AppCaptureEnabled'") ? o.capture : l.includes("'GameDVR_Enabled'") ? o.dvr : l.includes("'AllowGameDVR'") ? o.policy : undefined;
      return is === undefined ? [] : [`${/'(o?\d+=)'/.exec(l)![1]}${is}`];
    }).join("\n");
    const rows = (read: SettingsRead) => settingGroups(read, { kind: "tower" }).flatMap((g) => g.rows).find((x) => x.recipe === game)!.now;
    const row = (o: Parameters<typeof printed>[0]) => settingStateWords(game, rows(parseSettingsRead(printed(o))));
    expect(row({})).toBe("On");
    expect(settingNowWords(game, rows(parseSettingsRead("")))).toBe("On (Windows default)");
    expect(row({ capture: "1", dvr: "1" })).toBe("On");
    expect(row({ capture: "1" })).toBe("On");
    expect(row({ capture: "0", dvr: "0" })).toBe("Off");
    expect(row({ capture: "0" })).toBe("Partly off, set outside Rig");
    expect(row({ dvr: "0" })).toBe("Partly off, set outside Rig");
    expect(row({ capture: "1", dvr: "0" })).toBe("Mixed, set outside Rig");
    for (const account of [{}, { capture: "1", dvr: "1" }, { capture: "0" }, { capture: "0", dvr: "0" }]) expect(row({ ...account, policy: "0" })).toBe("Off, set for everyone here");
    expect(row({ policy: "1" })).toBe("On");
    // The policy is read by a later script than the two values: until it has run, the row says nothing.
    const parts = settingsReadScripts().map((): string | null => "");
    parts[settingsReadScripts().findIndex((x) => x.includes("'AllowGameDVR'"))] = null;
    expect(settingStateWords(game, rows(parseSettingsRead(parts)))).toBe("Not read");
  });

  // The dialog used to say "Now: Windows default." without saying whether extensions were shown or hidden.
  it("says what a setting is now in its dialog, even when nothing is set and Windows' own value applies", () => {
    const now = (id: string, values: (string | null)[]) => settingNowWords(r(id), settingNow(r(id), values));
    expect(now("fileExtensions", [null])).toBe("Hidden (Windows default)");
    expect(now("hiddenFiles", [null])).toBe("Hidden (Windows default)");
    expect(now("darkMode", [null, null])).toBe("Light (Windows default)");
    expect(now("endTaskOnTaskbar", [null])).toBe("Off (Windows default)");
    expect(now("fileExtensions", ["0"])).toBe("Shown");
    // A policy that isn't set leaves it to the program's own setting, which Rig can't see; it says so.
    expect(now("copilot", [null])).toBe("Not set, so Windows' own setting applies");
    expect(now("edgeStartupBoost", [null])).toBe("Not set, so Edge's own setting applies");
    expect(now("braveExtras", windowsRead(r("braveExtras")))).toBe("Not set, so Brave's own setting applies");
    expect(now("menuDelay", [null])).toBe("400 ms (Windows default)");
    expect(now("storageSense", [null])).toBe("Not set, so Windows uses its own default");
    expect(now("classicContextMenu", [null])).toBe("Short menu (Windows default)");
    expect(now("updateDelay", windowsRead(r("updateDelay")))).toBe("Windows default");
    // Every setting says its value, or why Rig can't: "Windows default" alone only where the value is called Default.
    for (const rec of SETTING_RECIPES) {
      const said = settingNowWords(rec, { kind: "windows" });
      const value = rec.comes ?? (rec.windows === undefined ? undefined : recipeValueWords(rec, rec.windows));
      expect(said, rec.id).toBe(value === undefined ? said : value === "Default" ? "Windows default" : `${value} (Windows default)`);
      if (value !== "Default") expect(said, rec.id).not.toBe("Windows default");
    }
  });

  // After Apply the card's first line used to be the raw registry value, "HideFileExt 1 → 0".
  it("words a setting's change by its values, Hidden → Shown, never the registry's numbers", () => {
    const key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced";
    const ext = (before: string | null, after: string | null): TouchChange[] => [{ touch: { kind: "registry", key, value: "HideFileExt" }, before, after }];
    const show = { kind: "recipe" as const, id: "fileExtensions", params: { state: "show" } };
    expect(recipeChangeWords(show, ext("1", "0"))).toEqual({ name: "File extensions", before: "Hidden", after: "Shown" });
    expect(recipeChangeWords(show, ext(null, "0"))).toEqual({ name: "File extensions", before: "Hidden", after: "Shown" });
    expect(recipeChangeWords(show, ext("7", "0"))).toEqual({ name: "File extensions", before: "Set outside Rig", after: "Shown" });
    // What was read doesn't show the value the step set: no words, so the card shows the raw values instead of a guess.
    expect(recipeChangeWords(show, ext("1", "1"))).toBeNull();
    expect(recipeChangeWords(show, [])).toBeNull();
    // A policy's place lives under Software\Policies, read back the same way.
    const pol = "HKCU\\Software\\Policies\\Microsoft\\Windows\\WindowsCopilot";
    expect(recipeChangeWords({ kind: "recipe", id: "copilot", params: { state: "off" } }, [{ touch: { kind: "registry", key: pol, value: "TurnOffWindowsCopilot" }, before: null, after: "1" }]))
      .toEqual({ name: "Windows Copilot", before: "Windows decides", after: "Off" });
  });
});
