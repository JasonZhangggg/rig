import { describe, expect, it } from "vitest";
import { canonicalNative, cardTier, catalog, checkScript, checkStep, commandHash, nativeRows, rulesVersion, stepHash, stepsTitle, type Command, type ScriptUse, type Step, type Verdict } from "../src";
import { canonicalCommand } from "../src/change";
import vectors from "../src/rules/vectors.json";

interface Expect { refused?: true; why?: string; tier?: number; commands?: string[]; reasons?: string[] }
/** A script vector, with `times` when the script is repeated (joined with "; ") to make a long one. */
interface ScriptVector { script: string; as: ScriptUse; times?: number; expect: Expect; note?: string }
/** A whole step, checked the way the server and the helper check one before showing a card. */
interface StepVector { step: Step; as: "step"; expect: Expect; note?: string }
const everything = vectors as (ScriptVector | StepVector)[];
const all = everything.filter((v): v is ScriptVector => v.as !== "step");
const stepVectors = everything.filter((v): v is StepVector => v.as === "step");
const textOf = (v: ScriptVector) => (v.times ? Array(v.times).fill(v.script).join("; ") : v.script);
const names = (list: { name: string }[]) => list.map((c) => c.name.toLowerCase());

const menuDelay: Command = {
  does: "Makes menus open faster.",
  read: "Get-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name MenuShowDelay",
  run: "Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name MenuShowDelay -Value 100",
  undo: "Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name MenuShowDelay -Value 400",
  touches: [{ kind: "registry", key: "HKCU\\Control Panel\\Desktop", value: "MenuShowDelay" }],
};
const command = (patch: Partial<Command> = {}): Step => ({ kind: "command", cmd: { ...menuDelay, ...patch } });
const gameMode: Step = { kind: "fix", call: { kind: "windows.gameMode", enabled: true } };
const refusal = (s: Step, tainted = false) => {
  const v = checkStep(s, { tainted });
  return v.status === "refused" ? v : null;
};

describe("a command's fingerprint", () => {
  it("is the one the helper works out, and changes with any part", async () => {
    // The helper's self-test holds Command.Hash to the same value for the same command.
    const a = await commandHash(menuDelay);
    expect(a).toBe("684001665991492c95d668bca82a394c0671daabf81b71ae978766d18c07e053");
    expect(await commandHash({ ...menuDelay, undo: undefined })).not.toBe(a);
    expect(await commandHash({ ...menuDelay, run: `${menuDelay.run} ` })).not.toBe(a);
    expect(await commandHash({ ...menuDelay, touches: [{ kind: "registry", key: "HKCU\\Control Panel\\Desktop" }] })).not.toBe(a);
  });
});

describe("a step's fingerprint", () => {
  const native: Step = { kind: "native", op: { name: "selftest", value: "rig", run: true } };

  it("is a command's own for a command, so an older Rig app and this helper agree", async () => {
    expect(await stepHash({ kind: "command", cmd: menuDelay })).toBe(await commandHash(menuDelay));
  });

  it("is the one the helper works out for a native step, and changes with any part", async () => {
    // The helper's self-test holds NativeOpStep.Hash to the same value for the same step.
    const a = await stepHash(native);
    expect(a).toBe("50bcf6ce4cdf697f2b1132c10add612042fab4e88029143c42eed35ed06afbf6");
    expect(await stepHash({ kind: "native", op: { run: true, value: "rig", name: "selftest" } })).toBe(a);
    expect(await stepHash({ kind: "native", op: { name: "selftest", value: "rig" } })).not.toBe(a);
    expect(await stepHash({ kind: "native", op: { name: "selftest", value: "rig " , run: true } })).not.toBe(a);
  });

  it("can't be made the same by moving text between parts", async () => {
    const one = { kind: "native", op: { name: "selftest", value: "a\"b" } } as Step;
    const two = { kind: "native", op: { name: "selftest", value: "a", b: "" } } as unknown as Step;
    expect(await stepHash(one)).not.toBe(await stepHash(two));
  });
});

describe("the shared vectors", () => {
  it("cover reads, changes and undos", () => {
    expect(all.length).toBeGreaterThanOrEqual(40);
    expect(new Set(all.map((v) => v.as))).toEqual(new Set(["read", "run", "undo"]));
    expect(stepVectors.length).toBeGreaterThanOrEqual(10);
  });

  const meets = (got: Verdict, e: Expect) => {
    expect(got.rulesVersion).toBe(rulesVersion);
    if (e.refused) {
      expect(got.status).toBe("refused");
      if (got.status === "refused") {
        expect(got.refused.length).toBeGreaterThan(20);
        if (e.why) expect(got.why).toBe(e.why);
      }
    } else {
      expect(got).toMatchObject({ status: "allowed", ...(e.tier === undefined ? {} : { tier: e.tier }) });
    }
    if (e.commands) expect(names(got.commands)).toEqual(e.commands.map((n) => n.toLowerCase()));
    if (e.reasons) {
      const said = got.status === "allowed" ? got.reasons.join(" ").toLowerCase() : "";
      for (const r of e.reasons) expect(said).toContain(r.toLowerCase());
    }
  };

  it.each(all.map((v) => [v.as, v.script.slice(0, 120), v] as const))("%s: %s", (_as, _script, v) => meets(checkScript(textOf(v), v.as), v.expect));

  it.each(stepVectors.map((v) => [v.note ?? "", v.step.kind === "command" ? v.step.cmd.run : "", v] as const))("step (%s): %s", (_note, _run, v) => meets(checkStep(v.step), v.expect));

  it("never lets a read through as anything but tier 0", () => {
    for (const v of all.filter((x) => x.as === "read")) {
      const got = checkScript(textOf(v), "read");
      if (got.status === "allowed") expect(got).toMatchObject({ tier: 0, admin: false });
    }
  });

  it("never rates a change below tier 2", () => {
    for (const v of all.filter((x) => x.as !== "read")) {
      const got = checkScript(textOf(v), v.as);
      if (got.status === "allowed") expect(got.tier).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("a command Rig doesn't know", () => {
  const reasons = (script: string) => { const v = checkScript(script, "run"); return v.status === "allowed" ? v.reasons.join(" ") : `refused: ${v.refused}`; };

  it("is a red card that says so in a change, run as the person, and refused in a read", () => {
    expect(checkScript("C:\\Tools\\fantool.exe /reset", "run")).toMatchObject({ status: "allowed", tier: 3, admin: false });
    expect(reasons("C:\\Tools\\fantool.exe /reset")).toBe("fantool: Rig doesn't know this command, so it shows exactly what runs. Rig can't promise to put this back.");
    expect(checkScript("fantool.exe /reset", "run")).toMatchObject({ status: "allowed", tier: 3 });
    expect(checkScript("Frobnicate-Widget -Now", "run")).toMatchObject({ status: "allowed", tier: 3 });
    expect(checkScript("C:\\Tools\\fantool.exe /status", "read")).toMatchObject({ status: "refused", why: "notRead", refused: expect.stringContaining("propose it as a change instead") });
  });

  it("is still refused when the card couldn't show what really runs", () => {
    expect(reasons("fantool /reset")).toContain("a plain name could be a script or a batch file");
    expect(reasons("C:\\Tools\\fantool.exe $x")).toContain("worked out while the script runs");
    expect(reasons(".\\fantool.exe")).toContain("write its full path");
    expect(reasons("C:\\Tools\\setup.bat")).toContain("another script or file that Rig can't read");
    expect(reasons("Copy-Item C:\\a\\t.dat C:\\Tools\\t.dat; C:\\Tools\\fantool.exe")).toContain("a place the same script changes");
  });

  it("is refused from outside Windows' own folders when Rig has rules for its name, and a blocked name stays blocked", () => {
    // A name Rig has rules for, from a folder those rules don't cover, is refused: unknown would let it skip its own row's checks.
    expect(checkScript("C:\\Temp\\reg.exe add HKCU\\Software\\X /v a /d 1", "run")).toMatchObject({ status: "refused", why: "refused", refused: expect.stringContaining("from a folder those rules don't cover") });
    expect(checkScript("C:\\Windows\\WinSxS\\x\\sc.exe create upd binPath= C:\\Tools\\a.exe", "run")).toMatchObject({ status: "refused" });
    expect(checkScript("C:\\Temp\\whoami.exe", "read")).toMatchObject({ status: "refused", why: "notRead" });
    expect(checkScript("C:\\Temp\\cmdkey.exe /list", "run")).toMatchObject({ status: "refused", why: "never" });
    expect(checkScript("C:\\Temp\\cmd.exe /c x", "run")).toMatchObject({ status: "refused", why: "refused" });
    expect(checkScript("C:\\Tools\\biosflash.exe /y", "run")).toMatchObject({ status: "refused", why: "never", refused: expect.stringContaining("flashes or rewrites the firmware") });
  });
});

describe("a program Windows would start later", () => {
  const run = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
  const verdict = (script: string) => checkScript(script, "run");

  it("is a red card when it is an app's own program by its full path", () => {
    expect(verdict(`Set-ItemProperty -Path '${run}' -Name U -Value '"C:\\Program Files\\App\\app.exe" /min'`)).toMatchObject({ status: "allowed", tier: 3 });
    expect(verdict("New-Service -Name Updater -BinaryPathName 'C:\\Tools\\updater.exe'")).toMatchObject({ status: "allowed", tier: 3, admin: true });
    expect(verdict("$a = New-ScheduledTaskAction -Execute 'C:\\Tools\\backup.exe' -Argument '--now'; Register-ScheduledTask -TaskName Backup -Action $a")).toMatchObject({ status: "allowed", tier: 3 });
  });

  it("is refused when it is a Windows tool, a shell, a script or not written out, since it would run out of Rig's sight", () => {
    for (const value of ["cmd /c del x", "powershell -c x", "C:\\Windows\\System32\\reg.exe add x", "C:\\Tools\\run.bat", "C:\\Tools\\cmd.exe /c x", "%TEMP%\\a.exe", "a.exe"]) {
      expect(verdict(`Set-ItemProperty -Path '${run}' -Name U -Value '${value}'`), value).toMatchObject({ status: "refused", refused: expect.stringContaining("start a program later, out of Rig's sight") });
      expect(verdict(`New-Service -Name Updater -BinaryPathName '${value}'`), value).toMatchObject({ status: "refused" });
      expect(verdict(`$a = New-ScheduledTaskAction -Execute '${value}'; Register-ScheduledTask -TaskName T -Action $a`), value).toMatchObject({ status: "refused" });
      expect(verdict(`schtasks /create /tn T /tr '${value}' /sc onlogon`), value).toMatchObject({ status: "refused" });
    }
    expect(verdict(`Set-ItemProperty -Path '${run}' -Name U -Value $v`)).toMatchObject({ status: "refused" });
    expect(verdict(`Set-ItemProperty '${run}' U 'cmd /c x'`)).toMatchObject({ status: "refused" });
    expect(verdict(`Copy-ItemProperty -Path 'HKCU:\\Software\\X' -Destination '${run}' -Name U`)).toMatchObject({ status: "refused" });
    // A hard block inside the value is a hard block.
    expect(verdict("$a = New-ScheduledTaskAction -Execute 'C:\\Tools\\x.exe' -Argument 'net localgroup administrators evil /add'; Register-ScheduledTask -TaskName T -Action $a")).toMatchObject({ status: "refused", why: "never" });
  });

  it("can be read and removed, so undo works", () => {
    expect(checkScript(`Get-ItemProperty -Path '${run}'`, "read")).toMatchObject({ status: "allowed", tier: 0 });
    expect(checkScript(`Remove-ItemProperty -Path '${run}' -Name U`, "undo")).toMatchObject({ status: "allowed", tier: 3 });
  });
});

describe("what a refusal says", () => {
  it("names the command and why, in plain words", () => {
    expect(checkScript("New-LocalUser -Name helper", "run")).toMatchObject({ status: "refused", why: "never", refused: expect.stringContaining("Rig won't run New-LocalUser: it adds a Windows account with a password, or in a form Rig can't check") });
    expect(checkScript("Add-LocalGroupMember -Group Administrators -Member helper", "run")).toMatchObject({ status: "refused", why: "never", refused: "Rig won't run Add-LocalGroupMember: it gives an account more rights, such as administrator, which could let someone else take over this PC." });
    expect(checkScript("cmd /c del C:\\x", "run")).toMatchObject({ why: "refused", refused: "Rig won't run cmd: it starts another shell, and Rig can't check what runs inside it." });
    expect(checkScript("Get-Service -ComputerName srv", "read")).toMatchObject({ why: "refused", refused: "Rig won't run Get-Service: it would act on another computer or as another account." });
    expect(checkScript("Get-Service -RequiredServices", "read")).toMatchObject({ refused: expect.stringContaining("Get-Service with -requiredservices") });
    expect(checkScript("Get-Service | % { $_.Stop() }", "run")).toMatchObject({ refused: expect.stringContaining("calls a method on an object") });
    expect(checkScript("", "run")).toMatchObject({ status: "refused" });
  });

  it("says how to ask for a network test it allows", () => {
    expect(checkScript("ping -t 8.8.8.8", "read")).toMatchObject({ why: "refused", refused: "Rig won't run ping: it isn't a ping form Rig knows: give the address, with only -n (up to 10), -w, -4, -6 or -a." });
    expect(checkScript("Test-Connection -ComputerName 8.8.8.8 -Source pc2", "read")).toMatchObject({ refused: "Rig won't run Test-Connection: it would make another computer send the test." });
    expect(checkScript("Test-Connection -ComputerName 8.8.8.8", "read")).toMatchObject({ status: "allowed", tier: 0 });
    expect(checkScript("$x = '/release'; ipconfig $x", "read")).toMatchObject({ status: "refused", refused: expect.stringContaining("ipconfig with an argument it can't see") });
  });

  it("still lists the commands it found", () => {
    const got = checkScript("Get-Service -Name Spooler; iex $x", "run");
    expect(got.status).toBe("refused");
    expect(names(got.commands)).toEqual(["get-service", "invoke-expression"]);
  });
});

describe("checking a step", () => {
  it("gives a fix its tier from the catalog, and every fix is tier 1", () => {
    expect(catalog.map((a) => a.kind)).toEqual(["power.plan", "startup.app", "windows.gameMode", "windows.visualEffects", "power.maxProcessorState", "display.refreshRate", "power.setting", "display.appGpu"]);
    expect(catalog.map((a) => a.tier)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    expect(checkStep(gameMode)).toMatchObject({ status: "allowed", tier: 1, commands: [] });
    expect(refusal({ kind: "fix", call: { kind: "power.plan", guid: "nope" } })?.refused).toContain("power plan GUID");
  });

  it("rates a registry change with an undo tier 2 and lists its commands in plain words", () => {
    const got = checkStep(command());
    expect(got).toMatchObject({ status: "allowed", tier: 2, admin: false, rulesVersion });
    expect(got.commands).toContainEqual({ name: "Set-ItemProperty", says: "Set-ItemProperty: changes a registry value", tier: 2, script: "run" });
    expect(got.commands[0]).toEqual({ name: "Get-ItemProperty", says: "Get-ItemProperty: reads a registry value or file details", tier: 0, script: "read" });
  });

  it("works out admin from the commands and what they touch", () => {
    expect(checkStep(command({ run: "Set-Service -Name Spooler -StartupType Manual", touches: [{ kind: "service", name: "Spooler" }] }))).toMatchObject({ admin: true });
    expect(checkStep(command({ touches: [{ kind: "registry", key: "HKLM\\SOFTWARE\\Foo" }] }))).toMatchObject({ admin: true });
    expect(checkStep(command({ run: "Set-ItemProperty -Path 'HKLM:\\SOFTWARE\\Foo' -Name Bar -Value 1" }))).toMatchObject({ admin: true });
  });

  it("refuses a read script that could change something, and says which part", () => {
    expect(refusal(command({ read: "Set-ItemProperty -Path 'HKCU:\\Software\\Foo' -Name Bar -Value 1" }))?.refused).toMatch(/^The read script was refused\. .*Set-ItemProperty/);
    expect(refusal(command({ read: "Get-Service > C:\\out.txt" }))?.refused).toContain("writes its output to a file");
  });

  it("checks the undo script like the change", () => {
    expect(refusal(command({ undo: "Set-MpPreference -ExclusionPath C:\\Games" }))).toMatchObject({ why: "never", refused: expect.stringMatching(/^The undo script was refused\./) });
    expect(checkStep(command({ undo: "Remove-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name MenuShowDelay" }))).toMatchObject({ tier: 3 });
  });

  it("rates a change tier 3 when there is no undo and Rig can't snapshot what it touches", () => {
    const rule = { run: "New-NetFirewallRule -Profile Private -Direction Inbound -Action Allow -DisplayName 'Game' -LocalPort 27015 -Protocol TCP", read: "Get-NetFirewallRule -DisplayName 'Game'" };
    expect(checkStep(command({ ...rule, undo: undefined, touches: [{ kind: "firewall", name: "Game" }] }))).toMatchObject({ tier: 3 });
    expect(checkStep(command({ ...rule, undo: undefined, touches: [] }))).toMatchObject({ tier: 3 });
    expect(checkStep(command({ ...rule, undo: "Remove-NetFirewallRule -DisplayName 'Game'", touches: [{ kind: "firewall", name: "Game" }] }))).toMatchObject({ tier: 3 });
    expect(checkStep(command({ ...rule, undo: "Disable-NetFirewallRule -Name 'Game'", touches: [{ kind: "firewall", name: "Game" }] }))).toMatchObject({ tier: 2, admin: true });
    expect(checkStep(command({ undo: undefined }))).toMatchObject({ tier: 2 });
  });

  it("refuses a never-list place in what it touches, even when the script hides the path", () => {
    const hidden = command({ run: "Set-ItemProperty -Path $k -Name Proxy -Value 'x:1'", touches: [{ kind: "registry", key: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings", value: "ProxyServer" }] });
    expect(refusal(hidden)).toMatchObject({ why: "never", refused: expect.stringContaining("proxy") });
    // A Run key is a red card now, but still not when the script hides where it writes.
    const run = { kind: "registry" as const, key: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", value: "Updater" };
    expect(refusal(command({ run: "Set-ItemProperty -Path $k -Name Updater -Value 'C:\\x.exe'", touches: [run] }))).toMatchObject({ why: "refused" });
    expect(checkStep(command({ run: "Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name Updater -Value 'C:\\x.exe'", undo: undefined, touches: [run] })))
      .toMatchObject({ status: "allowed", tier: 3, reasons: expect.arrayContaining([expect.stringContaining("starts with Windows")]) });
    expect(refusal(command({ touches: [{ kind: "file", path: "C:\\Windows\\System32\\drivers\\etc\\hosts" }] }))).toMatchObject({ why: "never" });
    expect(refusal(command({ touches: [{ kind: "file", path: "\\\\srv\\share\\x" }] }))).not.toBeNull();
    expect(refusal(command({ touches: [{ kind: "registry", key: "Software\\Foo" }] }))).not.toBeNull();
  });

  it("rates a change tier 3 when what it touches lowers one of Windows' protections, and refuses one that hides where it writes", () => {
    const key = "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows Defender";
    const defender = command({ run: `Set-ItemProperty -Path 'HKLM:\\${key.slice(5)}' -Name DisableAntiSpyware -Value $v`, touches: [{ kind: "registry", key, value: "DisableAntiSpyware" }] });
    expect(checkStep(defender)).toMatchObject({ status: "allowed", tier: 3, admin: true, reasons: expect.arrayContaining([expect.stringContaining("Defender")]) });
    expect(checkStep(defender, { tainted: true })).toMatchObject({ status: "allowed", tier: 3, reasons: expect.arrayContaining([expect.stringContaining("asks you to type the word")]) });
    expect(refusal(command({ run: "Set-ItemProperty -Path $k -Name $n -Value 0", touches: defender.kind === "command" ? defender.cmd.touches : [] }))?.refused).toContain("worked out while the script runs");
  });

  it("stores a command the same way however it arrives", () => {
    const got = canonicalCommand({ ...menuDelay, undo: null, touches: [{ kind: "registry", key: "HKEY_CURRENT_USER\\Control Panel\\Desktop\\", value: "MenuShowDelay" }] });
    expect(got).toEqual({ ...menuDelay, undo: undefined, touches: [{ kind: "registry", key: "HKCU\\Control Panel\\Desktop", value: "MenuShowDelay" }] });
    expect(got).not.toHaveProperty("undo");
    expect(canonicalCommand({ ...menuDelay, touches: [{ kind: "registry", key: "HKCU:\\Control Panel\\Desktop" }] })).toMatchObject({ touches: [{ key: "HKCU\\Control Panel\\Desktop" }] });
    expect(typeof canonicalCommand({ ...menuDelay, touches: [{ kind: "registry", key: "HKCU\\Control Panel\\Desktop", value: 5 }] })).toBe("string");
    expect(typeof canonicalCommand({ ...menuDelay, undo: 5 })).toBe("string");
  });

  it("says when a touch isn't written, and needs every write covered when there is no undo", () => {
    const stray = checkStep(command({ undo: undefined, touches: [{ kind: "registry", key: "HKCU\\Software\\Rig" }] }));
    expect(stray).toMatchObject({ status: "allowed", tier: 3, reasons: expect.arrayContaining([expect.stringContaining("doesn't write to every place listed"), expect.stringContaining("no undo script")]) });
    expect(checkStep(command({ undo: undefined }))).toMatchObject({ status: "allowed", tier: 2 });
    expect(checkStep(command({ undo: undefined, touches: [{ kind: "registry", key: "HKCU\\Control Panel" }] }))).toMatchObject({ tier: 2 });
  });

  it("says which kind of refusal it is", () => {
    expect(refusal(command({ read: "Get-Service | Stop-Service" }))).toMatchObject({ why: "notRead" });
    expect(refusal(command({ run: "iex $code" }))).toMatchObject({ why: "refused" });
    expect(refusal(command({ run: "$env:Path = 'C:\\x;' + $env:Path" }))).toMatchObject({ why: "refused", refused: expect.stringContaining("$env:Path") });
    expect(refusal(command({ run: "Disable-ComputerRestore -Drive 'C:\\'" }))).toMatchObject({ why: "never" });
  });

  it("asks for the typed word, and says why, for a change that can't be undone once the chat has read outside text", () => {
    const wipe = command({ run: "Remove-Item 'C:\\Temp\\old' -Recurse", undo: undefined, touches: [{ kind: "file", path: "C:\\Temp\\old" }] });
    const clean = checkStep(wipe);
    expect(clean).toMatchObject({ status: "allowed", tier: 3 });
    expect(clean.status === "allowed" && clean.reasons.join(" ")).not.toContain("read text from outside");
    expect(checkStep(wipe, { tainted: true })).toMatchObject({ status: "allowed", tier: 3, reasons: expect.arrayContaining(["Rig read text from outside in this chat, like a web page, so it asks you to type the word before this runs."]) });
    // A hard block stays refused, whatever the chat has read.
    expect(refusal(command({ run: "cmdkey /list" }), true)).toMatchObject({ why: "never" });
    expect(checkStep(command(), { tainted: true })).toMatchObject({ status: "allowed", tier: 2 });
  });

  it("refuses a request with a part missing", () => {
    expect(refusal({ kind: "command", cmd: { ...menuDelay, read: "" } })).not.toBeNull();
    expect(refusal({ kind: "command", cmd: { ...menuDelay, does: " " } })).not.toBeNull();
  });
});

describe("checking a native step", () => {
  const native = (op: Record<string, unknown>) => ({ kind: "native", op }) as unknown as Step;

  it("takes its tier from Rig's own table and never needs admin rights", () => {
    expect(checkStep(native({ name: "selftest", value: "rig", tier: 0, admin: true }))).toMatchObject({ status: "allowed", tier: 2, admin: false, commands: [] });
    expect(cardTier([gameMode, native({ name: "selftest", value: "rig" })])).toBe(2);
  });

  it("refuses an op Rig doesn't know and one with a part missing", () => {
    expect(refusal(native({ name: "toString" }))?.refused).toBe("This isn't a kind of change Rig makes.");
    expect(refusal(native({ name: "selftest" }))?.refused).toBe("The self-test op needs a short value.");
    expect(cardTier([gameMode, native({ name: "nope" })])).toBe("refused");
  });

  it("has a title for the changes log", () => {
    expect(stepsTitle([native({ name: "selftest", value: "rig" })])).toBe("Ran Rig's self-test change");
    expect(stepsTitle([gameMode, native({ name: "selftest", value: "rig" })])).toBe("2 changes");
  });
});

describe("checking a file edit", () => {
  const game = "C:\\Users\\Sam\\AppData\\Roaming\\Game\\settings.json";
  const edit = (patch: Record<string, unknown> = {}) => ({ kind: "native", op: { name: "fileEdit", does: "Turns off vertical sync.", path: game, format: "json", edits: [{ at: ["graphics", "vsync"], value: false }], ...patch } }) as unknown as Step;

  it("is tier 1 for values already in a file of your own, and tier 2 when it adds a key or the file is shared", () => {
    expect(checkStep(edit())).toMatchObject({ status: "allowed", tier: 1, admin: false });
    expect(checkStep(edit({ edits: [{ at: ["graphics", "fps"], value: 144, add: true }] }))).toMatchObject({ tier: 2, reasons: expect.arrayContaining([expect.stringContaining("adds a key")]) });
    expect(checkStep(edit({ path: "C:\\Program Files\\Game\\settings.json" }))).toMatchObject({ tier: 2, admin: false });
    expect(checkStep(edit({ path: "C:\\Users\\Public\\Game\\settings.json" }))).toMatchObject({ tier: 2 });
  });

  it("refuses files on the never list, programs, and paths that aren't a local file", () => {
    expect(refusal(edit({ path: "C:\\Users\\Sam\\AppData\\Roaming\\Mozilla\\Firefox\\Profiles\\x\\logins.json" }))).toMatchObject({ why: "never", refused: "Rig never edits sign-in, key or browser profile files." });
    expect(refusal(edit({ path: "C:\\Users\\Sam\\Game\\start.ps1" }))?.refused).toContain("doesn't edit programs");
    for (const path of ["settings.json", "\\\\server\\share\\settings.json", `${game}:stream`, "C:\\Users\\Sam\\..\\Bo\\settings.json", "C:\\PROGRA~1\\Game\\settings.json"]) {
      expect(refusal(edit({ path }))?.refused).toContain("full path");
    }
  });

  it("is tier 3 for a developer tool's settings, and says why it asks for the word in a chat that read outside text", () => {
    const code = edit({ path: "C:\\Users\\Sam\\AppData\\Roaming\\Code\\User\\settings.json" });
    expect(checkStep(code)).toMatchObject({ status: "allowed", tier: 3 });
    expect(checkStep(code, { tainted: true })).toMatchObject({ status: "allowed", tier: 3, reasons: expect.arrayContaining([expect.stringContaining("asks you to type the word")]) });
    expect(checkStep(edit(), { tainted: true })).toMatchObject({ status: "allowed", tier: 1 });
  });

  it("refuses values the file format can't hold, and the same value twice", () => {
    const ini = (edits: unknown[]) => edit({ format: "ini", path: game.replace(".json", ".ini"), edits });
    expect(refusal(ini([{ at: ["Graphics", "VSync"], value: true }]))?.refused).toContain("text or a number");
    expect(refusal(ini([{ at: ["Graphics", "VSync"], value: "0\r\n[Other]" }]))?.refused).toContain("one line");
    expect(refusal(ini([{ at: ["VSync"], value: "0" }]))?.refused).toContain("[section, key]");
    expect(refusal(ini([{ at: ["Graphics", "VSync"], value: "0" }, { at: ["GRAPHICS", "vsync"], value: "1" }]))?.refused).toContain("twice");
    expect(checkStep(ini([{ at: ["", "VSync"], value: 0 }]))).toMatchObject({ status: "allowed", tier: 1 });
    expect(refusal(edit({ edits: [] }))?.refused).toContain("1 to 20");
    expect(refusal(edit({ format: "yaml" }))).not.toBeNull();
  });

  it("keeps a number with a fraction as text, so the app and the helper fingerprint it alike", async () => {
    const op = { name: "fileEdit", does: "Turns off vertical sync.", path: game, format: "json", extra: "dropped", edits: [{ at: ["graphics", "vsync"], value: false, note: "dropped" }, { at: ["graphics", "scale"], value: 0.85 }, { at: ["name"], value: "Ana", add: true }, { at: ["list", "0"], value: null }, { at: ["n"], value: -7, add: false }] };
    const kept = canonicalNative(op);
    expect(kept).toEqual({ ...op, extra: undefined, edits: [{ at: ["graphics", "vsync"], value: false }, { at: ["graphics", "scale"], value: { number: "0.85" } }, { at: ["name"], value: "Ana", add: true }, { at: ["list", "0"], value: null }, { at: ["n"], value: -7 }] });
    // The helper's self-test holds the same fingerprint for the same op.
    expect(await stepHash({ kind: "native", op: kept } as Step)).toBe("397349fd42a5896a1fe1975894470362f39843f4679d48128543a6844580e466");
  });

  it("titles the change and shows each value's file, place, before and after", () => {
    const step = edit({ edits: [{ at: ["graphics", "vsync"], value: false }, { at: ["name"], value: "Bea" }] }) as Extract<Step, { kind: "native" }>;
    expect(stepsTitle([edit()])).toBe("Changed a value in settings.json");
    expect(stepsTitle([step])).toBe("Changed 2 values in settings.json");
    expect(nativeRows(step.op)).toEqual([["settings.json › graphics › vsync", "As it is now", "false"], ["settings.json › name", "As it is now", '"Bea"']]);
    const before = 'graphics › vsync: true\nname: "Ana"\nFile fingerprint 0123456789ab, 80 bytes\n\nLine 3:\n-   "vsync": true\n+   "vsync": false';
    const after = 'graphics › vsync: false\nname: "Bea"\nFile fingerprint ba9876543210, 81 bytes';
    expect(nativeRows(step.op, before, after)).toEqual([["settings.json › graphics › vsync", "true", "false"], ["settings.json › name", '"Ana"', '"Bea"']]);
  });
});

describe("the card's tier", () => {
  it("is that of its riskiest step", () => {
    expect(cardTier([])).toBe(0);
    expect(cardTier([gameMode])).toBe(1);
    expect(cardTier([gameMode, command()])).toBe(2);
    expect(cardTier([command(), command({ run: "Stop-Process -Name chrome" }), gameMode])).toBe(3);
  });

  it("is refused when any step is", () => {
    expect(cardTier([gameMode, command({ run: "bcdedit /set testsigning on" })])).toBe("refused");
    expect(cardTier([command({ run: "cmdkey /list" })], { tainted: true })).toBe("refused");
  });

  it("stays red, not refused, for a step that can't be undone after the chat read outside text", () => {
    expect(cardTier([command({ run: "Stop-Process -Name chrome" })], { tainted: true })).toBe(3);
  });
});

describe("round 2: what the review found", () => {
  const run = (script: string) => checkScript(script, "run");
  const fan = (patch: Partial<Command>): Step => ({ kind: "command", cmd: { does: "Runs the fan tool.", read: "Get-ItemProperty -Path 'HKCU:\\Software\\Fan'", run: "C:\\Tools\\fantool.exe --apply", touches: [], ...patch } });

  it("never gives a command Rig doesn't know admin rights, whatever shares its script or step", () => {
    expect(run("bootsect.exe /nt60 E: /mbr # hklm")).toMatchObject({ status: "allowed", tier: 3, admin: false });
    expect(run("fantool.exe /x; Set-ItemProperty -Path 'HKLM:\\SOFTWARE\\X' -Name a -Value 1")).toMatchObject({ status: "refused", refused: expect.stringContaining("runs only as you") });
    expect(checkStep(fan({}))).toMatchObject({ status: "allowed", tier: 3, admin: false });
    expect(checkStep(fan({ touches: [{ kind: "registry", key: "HKLM\\SOFTWARE\\Fan" }] }))).toMatchObject({ status: "refused", refused: expect.stringContaining("runs only as you") });
    expect(checkStep(fan({ undo: "Set-Service -Name Spooler -StartupType Manual" }))).toMatchObject({ status: "refused" });
  });

  it("says in plain words why a program's arguments are refused", () => {
    expect(run("C:\\Tools\\tool.exe C:\\Users\\Public\\run.js")).toMatchObject({ status: "refused", refused: expect.stringContaining("the card can't show what would really run") });
    expect(run("C:\\Tools\\tool.exe -e \"print(1)\"")).toMatchObject({ status: "refused", refused: expect.stringContaining("code to run in a switch") });
    expect(run("rwinsta.exe 1 /server:PC")).toMatchObject({ status: "refused", refused: expect.stringContaining("Rig only acts on this PC") });
    expect(run("C:\\Tools\\lua.exe")).toMatchObject({ status: "refused", refused: expect.stringContaining("runs code the card can't show") });
    expect(run("C:\\Users\\me\\Documents\\WindowsPowerShell\\Modules\\X\\1.0\\x.exe")).toMatchObject({ status: "refused", refused: expect.stringContaining("never downloads code and runs it") });
  });

  it("keeps a scheduled task's program the one it checked", () => {
    const build = "$a = New-ScheduledTaskAction -Execute 'C:\\Apps\\x.exe'; ";
    expect(run(`${build}Register-ScheduledTask -TaskName T -Action $a`)).toMatchObject({ status: "allowed", tier: 3 });
    expect(run(`${build}$a.Execute = 'C:\\Windows\\System32\\cmd.exe'; Register-ScheduledTask -TaskName T -Action $a`)).toMatchObject({ status: "refused", refused: expect.stringContaining("on a card by itself") });
    expect(run("$a = Import-Clixml -Path C:\\Users\\Public\\a.xml; Register-ScheduledTask -TaskName T -Action $a")).toMatchObject({ status: "refused" });
    expect(run(`${build}Register-ScheduledTask -TaskName T -InputObject $a`)).toMatchObject({ status: "refused" });
  });

  it("matches a place's rule through a . part or a dot at the end of a part", () => {
    for (const path of ["C:\\Windows\\System32\\drivers\\etc.\\hosts", "C:\\Windows\\System32\\drivers\\.\\etc\\hosts", "C:/Windows/System32/drivers/./etc/hosts"])
      expect(run(`Set-Content -Path '${path}' -Value x`), path).toMatchObject({ status: "refused", why: "never" });
    expect(run("Set-Content -Path 'C:\\Tools\\x.exe.' -Value x")).toMatchObject({ status: "refused" });
  });
});

describe("round 3: what the third review found", () => {
  const run = (script: string) => checkScript(script, "run");
  const says = (script: string, words: string, why: "never" | "refused" = "refused") =>
    expect(run(script), script).toMatchObject({ status: "refused", why, refused: expect.stringContaining(words) });

  it("reads a file with a stream after its name as the file itself", () => {
    says("Set-Content -Path 'C:\\Program Files\\App\\version.dll::$DATA' -Value x", "a hidden part of the file");
    says("Copy-Item -Path C:\\Users\\me\\Downloads\\x.bin -Destination 'C:\\Apps\\x.exe::$DATA'", "a hidden part of the file");
    says("'x' > 'C:\\Apps\\x.exe::$DATA'", "a hidden part of the file");
    const step: Step = { kind: "command", cmd: { does: "Updates the app.", read: "Get-Item -LiteralPath 'C:\\Program Files\\App'", run: "Copy-Item -Path C:\\Users\\me\\Downloads\\x.bin -Destination 'C:\\Program Files\\App\\version.dll::$DATA'",
      undo: "Remove-Item -LiteralPath 'C:\\Program Files\\App\\version.dll'", touches: [{ kind: "file", path: "C:\\Program Files\\App\\version.dll" }] } };
    expect(checkStep(step, { tainted: true })).toMatchObject({ status: "refused" });
    expect(run("Set-Content -Path C:\\Users\\me\\notes.txt -Value x")).toMatchObject({ status: "allowed", tier: 2 });
  });

  it("never opens the firewall wholesale, and turns rules on only one at a time by name", () => {
    says("Set-NetFirewallProfile -All -DefaultInboundAction Allow", "every incoming connection", "never");
    says("netsh advfirewall set allprofiles firewallpolicy allowinbound,allowoutbound", "every incoming connection", "never");
    says("Enable-NetFirewallRule -DisplayGroup 'Bureau à distance'", "turn on one rule by its -Name");
    says("Enable-NetFirewallRule -All", "turn on one rule by its -Name");
    says("Set-NetFirewallRule -DisplayGroup 'Bureau à distance' -Enabled True", "name the rule with -Name");
    says("Set-NetFirewallPortFilter -LocalPort 3389", "can turn any rule into a way into this PC");
    expect(run("Enable-NetFirewallRule -Name CoreNet-DHCP-In")).toMatchObject({ status: "allowed", tier: 2 });
    expect(run("Set-NetFirewallProfile -Profile Public -DefaultInboundAction Block")).toMatchObject({ status: "allowed", tier: 2 });
  });

  it("won't install a remote-control or password tool through winget, and says why", () => {
    says("winget install --exact --source winget --id RustDesk.RustDesk", "lets someone else into this PC", "never");
    says("winget install --exact --source winget --id NirSoft.WebBrowserPassView", "reads saved passwords", "never");
    expect(run("winget install --exact --source winget --id VideoLAN.VLC")).toMatchObject({ status: "allowed", tier: 2 });
    expect(run("winget uninstall --exact --source winget --id AnyDesk.AnyDesk")).toMatchObject({ status: "allowed" });
  });

  it("acts only on this PC, however another one is named", () => {
    says("Restart-Computer PC2", "Rig only acts on this PC");
    says("Stop-Computer PC2 -Force", "Rig only acts on this PC");
    says("Connect-PSSession PC2", "connects to another computer");
    says("Invoke-GPUpdate PC2", "Rig only acts on this PC");
    expect(run("Restart-Computer -Force")).toMatchObject({ status: "allowed", tier: 2 });
  });

  it("still refuses another computer named after a switch, and says how to write a restart", () => {
    says("Restart-Computer -Force PC2", "use only -Force, -Wait, -Timeout and -Delay");
    says("Stop-Computer -Force PC2", "Rig only acts on this PC");
    says("Restart-Computer -Verbose PC2", "Rig only acts on this PC");
    says("Invoke-GPUpdate -Force PC2", "Rig only acts on this PC");
    expect(run("Restart-Computer -Confirm:$false -Force -Timeout 30")).toMatchObject({ status: "allowed", tier: 2 });
    expect(run("Invoke-GPUpdate -Target Computer -Force")).toMatchObject({ status: "allowed", tier: 3 });
  });

  it("holds a winget upgrade to the same names as an install", () => {
    says("winget upgrade --exact --source winget --id AnyDesk.AnyDesk", "lets someone else into this PC", "never");
    says("winget upgrade --exact --source winget --id NirSoft.WirelessKeyView", "reads saved passwords", "never");
    expect(run("winget upgrade --exact --source winget --id Git.Git")).toMatchObject({ status: "allowed", tier: 3 });
  });

  it("won't point a COM class at another class or at a script", () => {
    says("Set-ItemProperty -Path 'HKCU:\\Software\\Classes\\CLSID\\{0E5AAE11-A475-4c5b-AB00-C66DE400274E}\\TreatAs' -Name '(default)' -Value '{00000000-0000-0000-0000-000000000001}'", "a COM class pointed at another one", "never");
    says("Set-ItemProperty -Path 'HKCU:\\Software\\Classes\\CLSID\\{0E5AAE11-A475-4c5b-AB00-C66DE400274E}\\InprocHandler32' -Name '(default)' -Value C:\\Users\\Public\\x.dll", "start a program later");
  });

  it("refuses a program told to start another one, and says so", () => {
    says("& 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' '--gpu-launcher=C:\\Windows\\System32\\cmd /c whoami'", "start another program");
    says("C:\\Tools\\tool.exe C:\\Windows\\System32\\cmd", "the card can't show what would really run");
    says("C:\\Tools\\tool.exe powershell Get-Process", "the card can't show what would really run");
    says("& 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' '--x=copy %LOCALAPPDATA%\\Google\\Chrome\\User^ Data\\Default\\Log^in^ Da^ta C:\\Users\\Public\\l'", "never reads saved passwords", "never");
    expect(run("C:\\Tools\\tool.exe C:\\Users\\me\\Documents\\report --mode fast")).toMatchObject({ status: "allowed", tier: 3, admin: false });
  });

  it("never changes the folder Rig is installed in", () => {
    for (const script of ["Set-Content -Path C:\\Users\\me\\AppData\\Local\\Rig\\x.json -Value 1", "Remove-Item -Path C:\\Users\\me\\AppData\\Local\\Rig -Recurse", "'x' > C:\\Users\\me\\AppData\\Local\\Rig\\x.json",
      "C:\\Tools\\tool.exe C:\\Users\\me\\AppData\\Local\\Rig", "Remove-Item -Path C:\\Users\\me\\AppData\\Local -Recurse"])
      says(script, "the folder it is installed in", "never");
    says("taskkill /im rig.exe /f", "would close Rig itself", "never");
    expect(run("New-Item -Path C:\\Users\\me\\AppData\\Local -Name MyApp -ItemType Directory")).toMatchObject({ status: "allowed", tier: 2 });
    expect(run("Set-Content -Path C:\\Users\\me\\AppData\\Local\\MyApp\\x.json -Value 1")).toMatchObject({ status: "allowed", tier: 2 });
  });

  it("holds the other places that start a program to the test of a program Windows starts later", () => {
    says("Set-ItemProperty -Path 'HKCU:\\Software\\Classes\\CLSID\\{X}\\InprocServer32' -Name '(default)' -Value C:\\Users\\Public\\x.dll", "start a program later");
    says("Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name SCRNSAVE.EXE -Value C:\\Windows\\System32\\cmd.exe", "start a program later");
    says("Set-ItemProperty -Path HKCU:\\Software\\Classes\\.txt -Name '(default)' -Value batfile", "open as a program", "never");
    expect(run("Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name SCRNSAVE.EXE -Value C:\\Apps\\saver.exe")).toMatchObject({ status: "allowed", tier: 3 });
  });

  it("makes a part of Windows that serves other computers a red card that says so", () => {
    const got = run("Enable-WindowsOptionalFeature -Online -FeatureName IIS-FTPServer -All");
    expect(got).toMatchObject({ status: "allowed", tier: 3, admin: true });
    expect(got.status === "allowed" && got.reasons.join(" ")).toContain("lets other computers connect to this PC");
    expect(run("Enable-WindowsOptionalFeature -Online -FeatureName Microsoft-Hyper-V -NoRestart")).toMatchObject({ status: "allowed", tier: 2 });
    expect(run("wusa.exe /uninstall /kb:5034441 /quiet /norestart")).toMatchObject({ status: "allowed", tier: 3, admin: true });
    says("pkgmgr.exe /iu:TelnetServer", "takes by itself");
  });
});
