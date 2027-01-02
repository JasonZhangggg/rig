// Rig's recipes: a typed step that compiles to the shorthands from Rig's own
// table, checked like the command it makes. The shared vectors hold one of each
// as the helper sees it.

import { describe, expect, it } from "vitest";
import { RECIPES, RECIPE_SETS, canonicalRecipe, recipeCaution, recipeMisfit, cardTier, setSteps, checkStep, commandHash, helperStep, recipeCommand, recipeSetting, stepHash, stepsTitle, takesEffectWords, writesPolicy, type Command, type RecipeStep } from "../src";
import vectors from "../src/rules/vectors.json";

const recipe = (id: string, params: Record<string, unknown>) => ({ kind: "recipe", id, params }) as RecipeStep;
const built = (c: Command | string): Command => {
  if (typeof c === "string") throw new Error(c);
  return c;
};
const valuesOf = (r: (typeof RECIPES)[number]): Record<string, string | number>[] =>
  r.repair ? [{}] : Object.entries(r.params).flatMap(([name, p]) => ("values" in p ? p.values : [p.min, p.max]).map((v) => ({ [name]: v })));

describe("Rig's recipes", () => {
  it("each take one typed param, or none for a repair, say what each value does and when it takes effect", () => {
    expect(RECIPES.length).toBeGreaterThanOrEqual(12);
    expect(new Set(RECIPES.map((r) => r.id)).size).toBe(RECIPES.length);
    for (const r of RECIPES) {
      expect(Object.keys(r.params), r.id).toHaveLength(r.repair ? 0 : 1);
      expect(["now", "sign out", "restart", "app restart"], r.id).toContain(r.takesEffect);
      expect(!!r.app, r.id).toBe(r.takesEffect === "app restart");
      for (const params of valuesOf(r)) {
        const step = recipe(r.id, params);
        const cmd = built(recipeCommand(step));
        expect(cmd.does, r.id).toMatch(/^[A-Z].{10,200}\.$/);
        expect(checkStep(step), `${r.id} ${JSON.stringify(params)}`).toMatchObject({ status: "allowed" });
      }
    }
  });

  it("list each under a group, and warn or limit only away from the value Windows comes with", () => {
    for (const r of RECIPES) {
      expect(r.group, r.id).toMatch(/^(privacy|start|explorer|look|input|system|power|network|performance|browsers|updates|repair)$/);
      const values = Object.values(r.params).flatMap((p) => ("values" in p ? p.values : []));
      if (r.windows !== undefined) expect(values, r.id).toContain(r.windows);
      if (r.caution) expect(r.caution, r.id).toMatch(/^[A-Z].{10,200}\.$/);
    }
    expect(recipeCaution(recipe("hibernation", { state: "off" }))).toMatch(/^Turns off fast startup/);
    expect(recipeCaution(recipe("hibernation", { state: "on" }))).toBeUndefined();
    expect(recipeCaution(recipe("edgeExtras", { state: "on" }))).toMatch(/managed/);
    const laptop = { kind: "laptop" as const }, tower = { kind: "tower" as const, memoryGb: 32 };
    expect(recipeMisfit(recipe("hibernation", { state: "off" }), laptop)).toBe("Not for laptops");
    expect(recipeMisfit(recipe("hibernation", { state: "on" }), laptop)).toBeNull();
    expect(recipeMisfit(recipe("s3Sleep", { sleep: "s3" }), tower)).toBe("Only for laptops");
    expect(recipeMisfit(recipe("svchostGrouping", { services: "grouped" }), tower)).toBe("Only for 8 GB of memory or less");
    expect(recipeMisfit(recipe("svchostGrouping", { services: "grouped" }), { kind: "tower" })).toBeNull();
    expect(recipeMisfit(recipe("utcClock", { clock: "utc" }), tower)).toBeNull();
  });

  it("are the vectors the helper's selftest parses, one for each recipe", () => {
    const ones = (vectors as { recipe?: { id: string; params: Record<string, unknown> }; step?: { cmd: Command }; expect?: { tier?: number } }[]).filter((v) => v.recipe);
    expect(ones.map((v) => v.recipe!.id).sort()).toEqual(RECIPES.map((r) => r.id).sort());
    for (const v of ones) {
      const step = recipe(v.recipe!.id, v.recipe!.params);
      expect(recipeCommand(step), v.recipe!.id).toEqual(v.step!.cmd);
      expect(checkStep(step)).toMatchObject({ status: "allowed", tier: v.expect!.tier });
    }
  });

  it("get the tier, admin rights and checks of the command they compile to, and say they're Rig's own", () => {
    const step = recipe("fastStartup", { state: "off" });
    const cmd = built(recipeCommand(step));
    expect(cmd.touches).toEqual([{ kind: "registry", key: "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power", value: "HiberbootEnabled" }]);
    expect(cmd.run).toContain("-Name 'HiberbootEnabled' -Type DWord -Value 0");
    const own = checkStep({ kind: "command", cmd });
    const got = checkStep(step);
    expect(got).toMatchObject({ status: "allowed", tier: 2, admin: true, commands: own.commands });
    expect(got.status === "allowed" && got.reasons[0]).toBe("One of Rig's own recipes, not a command Claude wrote.");
    expect(helperStep(step)).toEqual({ kind: "command", cmd });
  });

  it("turn Game Bar recording on or off for the person's own account, with no admin rights and no policy", () => {
    for (const [state, n] of [["off", 0], ["on", 1]] as const) {
      const step = recipe("gameRecording", { state });
      const cmd = built(recipeCommand(step));
      expect(cmd.touches).toEqual([
        { kind: "registry", key: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR", value: "AppCaptureEnabled" },
        { kind: "registry", key: "HKCU\\System\\GameConfigStore", value: "GameDVR_Enabled" },
      ]);
      expect(cmd.run).toContain(`-Name 'AppCaptureEnabled' -Type DWord -Value ${n}`);
      expect(cmd.run).toContain(`-Name 'GameDVR_Enabled' -Type DWord -Value ${n}`);
      expect(`${cmd.read}\n${cmd.run}`).not.toMatch(/HKLM|Policies/);
      expect(cmd.does).toMatch(/your account/);
      expect(checkStep(step)).toMatchObject({ status: "allowed", tier: 2, admin: false });
    }
  });

  it("set every value a recipe lists, and write a number param as the type wants", () => {
    const dark = built(recipeCommand(recipe("darkMode", { state: "dark" })));
    expect(dark.touches.map((t) => t.kind === "registry" && t.value)).toEqual(["AppsUseLightTheme", "SystemUsesLightTheme"]);
    expect(dark.run.match(/New-Item/g)).toHaveLength(1);
    expect(dark.run).toContain("-Name 'AppsUseLightTheme' -Type DWord -Value 0");
    expect(dark.run).toContain("-Name 'SystemUsesLightTheme' -Type DWord -Value 0");
    expect(built(recipeCommand(recipe("menuDelay", { ms: 250 }))).run).toContain("-Name 'MenuShowDelay' -Type String -Value '250'");
    expect(built(recipeCommand(recipe("sysMain", { state: "off" }))).run).toBe("Set-Service -Name 'SysMain' -StartupType Disabled");
    const web = built(recipeCommand(recipe("startWebSearch", { state: "off" })));
    expect(web.touches).toEqual([{ kind: "registry", key: "HKCU\\Software\\Policies\\Microsoft\\Windows\\Explorer", value: "DisableSearchBoxSuggestions" }]);
  });

  it("refuse an unknown recipe or a value off its list in plain words, before building anything", () => {
    const words = (s: RecipeStep) => {
      const v = checkStep(s);
      return v.status === "refused" ? v.refused : `allowed: ${JSON.stringify(v)}`;
    };
    expect(words(recipe("hdr", { state: "off" }))).toBe("This isn't one of Rig's recipes.");
    expect(words(recipe("toString", {}))).toBe("This isn't one of Rig's recipes.");
    expect(words(recipe("fileExtensions", { state: "maybe" }))).toBe("state must be show or hide.");
    expect(words(recipe("taskbarSearch", { state: 1 }))).toBe("state must be hidden, icon or box.");
    expect(words(recipe("fileExtensions", {}))).toBe("state must be show or hide.");
    expect(words(recipe("fileExtensions", { state: "show", key: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" }))).toBe("fileExtensions takes only state.");
    for (const ms of [4001, -1, 1.5, "100", Number.NaN]) expect(words(recipe("menuDelay", { ms }))).toBe("ms must be a whole number from 0 to 4000.");
    expect(words({ kind: "recipe", id: "fileExtensions" } as unknown as RecipeStep)).toBe("state must be show or hide.");
    expect(helperStep(recipe("nope", {}))).toBe("This isn't one of Rig's recipes");
  });

  it("never put the model's text into a script", () => {
    expect(recipeCommand(recipe("fileExtensions", { state: "show'; Remove-Item C:\\x; '" }))).toBe("state must be show or hide");
    for (const r of RECIPES) {
      for (const params of valuesOf(r)) {
        const cmd = built(recipeCommand(recipe(r.id, params)));
        const said = Object.values(params).filter((v) => typeof v === "string");
        for (const s of said) expect(`${cmd.read}\n${cmd.run}`, r.id).not.toContain(`'${s}'`);
      }
    }
  });

  it("approve what runs: a recipe's fingerprint is its command's", async () => {
    const step = recipe("hiddenFiles", { state: "show" });
    expect(await stepHash(step)).toBe(await commandHash(built(recipeCommand(step))));
    expect(await stepHash(step)).not.toBe(await stepHash(recipe("hiddenFiles", { state: "hide" })));
  });

  it("say when they take effect, and title the changes log with Rig's sentence", () => {
    const by = (id: string) => RECIPES.find((r) => r.id === id)!;
    expect(takesEffectWords(by("storageSense"))).toBe("Takes effect now.");
    expect(takesEffectWords(by("darkMode"))).toBe("Takes effect after you sign out and back in.");
    expect(takesEffectWords(by("sysMain"))).toBe("Takes effect after a restart.");
    expect(takesEffectWords(by("explorerOpensTo"))).toBe("Takes effect once you close File Explorer and open it again.");
    expect(takesEffectWords(by("fileExtensions"))).toBe("Takes effect after you sign out and back in.");
    expect(stepsTitle([recipe("fileExtensions", { state: "show" })])).toBe("Shows file extensions, like .txt, on file names in File Explorer");
  });
});

describe("a recipe's one setting, now and after", () => {
  it("says an unset policy leaves it to Edge's or Windows' own setting, so Now and After read as a real change", () => {
    expect(recipeSetting(recipe("edgeStartupBoost", { state: "off" }), null)).toMatchObject({ name: "Edge startup boost", now: "Edge's own setting", after: "Off", turn: "off" });
    expect(recipeSetting(recipe("edgeBackground", { state: "off" }), null)?.now).toBe("Edge's own setting");
    expect(recipeSetting(recipe("widgets", { state: "off" }), null)?.now).toBe("Windows' own setting");
    expect(recipeSetting(recipe("backgroundStoreApps", { state: "off" }), null)?.now).toBe("Windows' own setting");
  });

  it("names a set policy by its word, and leaves a missing plain registry value as Not set, since Rig doesn't know its default", () => {
    expect(recipeSetting(recipe("widgets", { state: "off" }), "1")?.now).toBe("On");
    expect(recipeSetting(recipe("edgeStartupBoost", { state: "off" }), "0")?.now).toBe("Off");
    expect(recipeSetting(recipe("advertisingId", { state: "off" }), null)?.now).toBe("Not set");
    expect(recipeSetting(recipe("widgets", { state: "off" }))?.now).toBeUndefined();
  });
});

describe("Rig's recipe sets", () => {
  it("are recipes from the list with a value each takes, few enough for one card", () => {
    expect(RECIPE_SETS.map((x) => x.id)).toEqual(["usual", "backgroundApps", "privacy"]);
    for (const set of RECIPE_SETS) {
      const steps = setSteps(set.id);
      expect(steps.length, set.id).toBeLessThanOrEqual(8);
      for (const s of steps) expect(canonicalRecipe(s), `${set.id} ${s.id}`).toEqual(s);
      expect(cardTier(steps), set.id).toBe(2);
    }
  });

  it("stop Edge, Widgets and Store apps running in the background with policies, which a managed PC refuses", () => {
    const cmds = setSteps("backgroundApps").map((s) => built(recipeCommand(s)));
    expect(cmds.flatMap((c) => c.touches)).toEqual([
      { kind: "registry", key: "HKLM\\Software\\Policies\\Microsoft\\Edge", value: "StartupBoostEnabled" },
      { kind: "registry", key: "HKLM\\Software\\Policies\\Microsoft\\Edge", value: "BackgroundModeEnabled" },
      { kind: "registry", key: "HKLM\\Software\\Policies\\Microsoft\\Dsh", value: "AllowNewsAndInterests" },
      { kind: "registry", key: "HKLM\\Software\\Policies\\Microsoft\\Windows\\AppPrivacy", value: "LetAppsRunInBackground" },
    ]);
    for (const c of cmds) expect(writesPolicy(c)).toBe(true);
    expect(cmds[3].run).toContain("-Name 'LetAppsRunInBackground' -Type DWord -Value 2");
    expect(built(recipeCommand(recipe("backgroundStoreApps", { state: "on" }))).run).toContain("-Value 0");
  });

  it("send Microsoft only the required diagnostic data, never a level Home and Pro ignore", () => {
    const [diag] = setSteps("privacy");
    expect(built(recipeCommand(diag)).run).toContain("-Name 'AllowTelemetry' -Type DWord -Value 1");
    expect(canonicalRecipe({ id: "diagnosticData", params: { level: "off" } })).toBe("level must be required or optional");
  });
});
