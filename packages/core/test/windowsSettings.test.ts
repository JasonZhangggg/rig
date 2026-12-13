// The Windows settings page's reads: every setting read at once by short read-only scripts, and each row's value now.
import { describe, expect, it } from "vitest";
import { RECIPES, STORE_APPS, checkScript, checkStep, parseSettingsRead, recipeOf, recipeWrites, settingGroups, settingNow, settingsReadScripts, SETTING_RECIPES, storeAppRows, storeAppStep, windowsRead } from "../src";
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
      for (const line of s.split("\n")) expect(line).toMatch(/^(Get-ItemProperty -LiteralPath '(HKLM|HKCU):\\[^']+' -Name '[^']+' -ErrorAction SilentlyContinue \| Select-Object -ExpandProperty '[^']+' \| ForEach-Object \{ '\d+=' \+ \$_ \}|Get-Service -Name '[A-Za-z]+' -ErrorAction SilentlyContinue \| ForEach-Object \{ '\d+=' \+ \$_\.StartType \}|Get-AppxPackage -Name '[A-Za-z0-9.]+' \| Select-Object -First 1 -ExpandProperty Version \| ForEach-Object \{ 'a\d+=' \+ \$_ \})$/);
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
    expect(settingNow(r("edgeExtras"), edge.map((v, i) => (i === 0 ? null : v)))).toEqual({ kind: "other" });
    expect(settingNow(r("fileExtensions"), ["7"])).toEqual({ kind: "other" });
  });
  it("reads a service that's there as a value, and one that isn't as missing", () => {
    expect(settingNow(r("sysMain"), ["Automatic"])).toEqual({ kind: "value", value: "on" });
    expect(settingNow(r("sysMain"), ["Manual"])).toEqual({ kind: "other" });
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

describe("the page's rows", () => {
  it("say why a change doesn't suit this PC and what it costs", () => {
    const row = (pc: { kind: "tower" | "laptop" }, id: string) => settingGroups(read(id, [null]), pc).flatMap((g) => g.rows).find((x) => x.recipe.id === id)!;
    expect(row({ kind: "laptop" }, "hibernation").misfit).toBe("Not for laptops");
    expect(row({ kind: "tower" }, "hibernation").misfit).toBeNull();
    expect(row({ kind: "tower" }, "hibernation").caution).toMatch(/^Turns off fast startup/);
    expect(row({ kind: "tower" }, "fileExtensions").caution).toBeUndefined();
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
