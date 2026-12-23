import { describe, expect, it } from "vitest";
import {
  appOutcomes, appUpdateOp, bigJump, canUpdate, checkStep, cleanAppUpdates, cleanDevSetup, devSetupForModel, folderLine, inPath, nativeRows, plainFolder, stepsTitle, whyNotUpdate,
  type AppUpdate, type AppUpdateOp, type HelperStep,
} from "../src";
import { DemoClient } from "../src/demo";

const step = (op: object): HelperStep => ({ kind: "native", op } as unknown as HelperStep);
const app = (over: Partial<AppUpdate> = {}): AppUpdate => ({ id: "Discord.Discord", name: "Discord", version: "1.0.9170", available: "1.0.9175", source: "winget", ...over });

describe("updating apps on one card", () => {
  it("puts every ticked app on one red card, so the typed word is asked once", () => {
    const op = appUpdateOp([app(), app({ id: "Git.Git", name: "Git", version: "2.47.0", available: "2.47.1" })]);
    const v = checkStep(step(op));
    expect(v).toMatchObject({ status: "allowed", tier: 3, admin: false });
    expect(stepsTitle([step(op)])).toBe("Updated 2 apps");
    expect(nativeRows(op)).toEqual([["Discord.Discord", "1.0.9170", "1.0.9175"], ["Git.Git", "2.47.0", "2.47.1"]]);
  });

  it("never updates a remote-control tool, as the app shorthand never installs one", () => {
    const v = checkStep(step(appUpdateOp([app({ id: "AnyDesk.AnyDesk" })])));
    expect(v).toMatchObject({ status: "refused", why: "never" });
    expect(canUpdate(app({ id: "AnyDesk.AnyDesk" }))).toBe(false);
    expect(whyNotUpdate(app({ id: "TeamViewer.TeamViewer" }))).toMatch(/remote-control/);
    expect(whyNotUpdate(app({ version: "< 2.0" }))).toMatch(/version/);
  });

  it("says how each app came out: updated, failed with winget's words, or not started", () => {
    const op: AppUpdateOp = { name: "appUpdate", apps: [{ id: "A.A", source: "winget", from: "1", to: "2" }, { id: "B.B", source: "winget", from: "1", to: "2" }, { id: "C.C", source: "winget", from: "1", to: "2" }] };
    const out = appOutcomes(op, "A.A: 2\nB.B: 1\nC.C: 1", "A.A: updated\nB.B: failed: it's open (0x8A150101)\nC.C: not started: time ran out");
    expect(out.map((o) => o.outcome)).toEqual(["updated", "failed", "notStarted"]);
    expect(out[1].why).toBe("it's open (0x8A150101)");
  });

  it("keeps only what it can use from the helper's list", () => {
    const r = cleanAppUpdates({ apps: [{ id: "Git.Git", name: "Git\u0007", version: "2.47.0", available: "2.47.1", source: "winget" }, { id: "x", source: "choco", version: "1", available: "2" }, { id: "Git.Git", source: "winget", version: "1", available: "2" }], skipped: ["Battle.net"] }, 5);
    expect(r).toEqual({ kind: "done", read: { at: 5, apps: [{ id: "Git.Git", name: "Git", version: "2.47.0", available: "2.47.1", source: "winget" }], skipped: ["Battle.net"] } });
    expect(cleanAppUpdates({ error: "x", missing: true }, 0)).toMatchObject({ kind: "failed", message: expect.stringMatching(/App Installer/) });
  });

  // Every update was ticked, two that change how an app works among them.
  it("tells a big jump from an app that counts up every few weeks", () => {
    expect(bigJump({ version: "20.18.0", available: "22.12.0" })).toBe(true);
    expect(bigJump({ version: "30.2.3", available: "31.0.0" })).toBe(true);
    expect(bigJump({ version: "1.95.3", available: "1.96.2" })).toBe(false);
    // A browser's next version is its ordinary update, and often its security one.
    expect(bigJump({ version: "131.0.6778.86", available: "132.0.6834.83" })).toBe(false);
    expect(bigJump({ version: "39.0.1", available: "40.1" })).toBe(false);
    expect(bigJump({ version: "566.14", available: "572.16" })).toBe(false);
  });

  // 7-Zip's and JetBrains' yearly updates waited for a tick of their own, and a new numbering didn't.
  it("takes a year's new number for the ordinary update, and a new way of numbering for a big one", () => {
    expect(bigJump({ version: "24.09", available: "25.00" })).toBe(false);
    expect(bigJump({ version: "2024.1", available: "2025.3" })).toBe(false);
    expect(bigJump({ version: "20.10.0", available: "22.12.0" })).toBe(true);
    expect(bigJump({ version: "41.0", available: "7.0" })).toBe(true);
    expect(bigJump({ version: "2019.4", available: "7.1" })).toBe(true);
    expect(bigJump({ version: "60.2", available: "2025.1" })).toBe(true);
  });
});

describe("WSL, Windows features, PATH and folder access", () => {
  it("sets each kind's tier in code, never from the step", () => {
    expect(checkStep(step({ name: "wsl", action: "install", distro: "Ubuntu-24.04", tier: 1 }))).toMatchObject({ status: "allowed", tier: 2 });
    expect(checkStep(step({ name: "wsl", action: "setDefault", distro: "Debian" }))).toMatchObject({ tier: 1 });
    expect(checkStep(step({ name: "wsl", action: "unregister", distro: "Debian" }))).toMatchObject({ tier: 3 });
    expect(checkStep(step({ name: "windowsFeature", feature: "sandbox", on: true }))).toMatchObject({ tier: 2, admin: true });
    expect(checkStep(step({ name: "userPath", folder: "C:\\Tools\\bin" }))).toMatchObject({ tier: 1, admin: false });
    expect(checkStep(step({ name: "folderAccess", path: "D:\\Photos" }))).toMatchObject({ tier: 2, admin: true });
  });

  it("never runs anything inside Linux", () => {
    expect(checkStep(step({ name: "wsl", action: "run", distro: "Ubuntu", command: "id" }))).toMatchObject({ status: "refused" });
    expect(checkStep(step({ name: "wsl", action: "install", distro: "Ubuntu; bash" }))).toMatchObject({ status: "refused" });
  });

  it("keeps folder access to your own folders", () => {
    for (const path of ["C:\\Windows\\Temp", "C:\\Program Files (x86)\\Steam", "E:\\ProgramData", "D:\\", "C:\\Users\\Default\\x", "C:\\Users\\Alex\\AppData\\Roaming\\x", "C:\\Users\\Alex"]) {
      expect(checkStep(step({ name: "folderAccess", path }))).toMatchObject({ status: "refused" });
    }
    expect(plainFolder("d:\\Old PC\\Documents\\")).toBe("D:\\Old PC\\Documents");
    expect(plainFolder("D:\\a\\..\\b")).toBeNull();
    expect(plainFolder("D:\\a*")).toBeNull();
  });

  it("reads the folder's owner and your access for the card", () => {
    const l = folderLine("Owner: S-1-5-21-1-2-3-1001 (an account from another Windows) | You: none | Entries: 3");
    expect(l).toEqual({ owner: "An account from another Windows", you: "none", old: true });
    expect(nativeRows({ name: "folderAccess", path: "D:\\Photos" }, "Owner: S-1-5-21-1-2-3-1001 (an account from another Windows) | You: none | Entries: 3", "Owner: S-1-5-21-1-2-3-1001 (an account from another Windows) | You: full | Entries: 4"))
      .toEqual([["Your account", "No access", "Full control"]]);
  });

  it("adds to the end of your PATH only, and finds a folder already there either way", () => {
    expect(checkStep(step({ name: "userPath", folder: "C:\\Users\\Alex\\Downloads" }))).toMatchObject({ status: "refused" });
    const p = { user: [{ folder: "C:\\Tools\\bin\\", exists: true }], machine: [{ folder: "C:\\WINDOWS\\system32", exists: true }] };
    expect(inPath(p, "c:\\tools\\BIN")).toBe("user");
    expect(inPath(p, "C:\\Windows\\System32")).toBe("machine");
    expect(inPath(p, "C:\\Go\\bin")).toBeNull();
  });

  it("keeps only the parts of the helper's read with the right shape, and tells Ask names and states", () => {
    const r = cleanDevSetup({ wsl: { installed: true, version: "2.3.26.0", distros: [{ name: "Ubuntu", state: "Running", version: 2, default: true }, { name: "bad name!", version: 2 }], online: [{ name: "Debian", friendly: "Debian GNU/Linux" }] }, features: [{ id: "wsl", state: "on" }, { id: "telnet", state: "on" }, { id: "vmp", state: "maybe" }], path: { user: [{ folder: "C:\\x", exists: false }], machine: [] }, virtualization: true }, 9);
    expect(r.wsl?.distros.map((d) => d.name)).toEqual(["Ubuntu"]);
    expect(r.features).toEqual([{ id: "wsl", state: "on" }]);
    expect(devSetupForModel(r)).toMatchObject({ wsl: { installed: true, distros: [{ name: "Ubuntu", version: 2, default: true }], online: ["Debian"] }, features: { wsl: "on" }, userPath: [{ folder: "C:\\x", exists: false }] });
  });
});

describe("the demo", () => {
  it("updates Atlas's apps one at a time, keeps the one that failed on the list, and Undo puts them back", async () => {
    DemoClient.pace = 0;
    const demo = new DemoClient();
    const before = await demo.appUpdates!("demo-atlas");
    if (before.kind !== "done") throw new Error("no read");
    expect(before.read.apps.length).toBe(14);
    const op = appUpdateOp(before.read.apps.filter(canUpdate));
    expect(op.apps.length).toBe(13);
    const preview = await demo.previewStep("demo-atlas", step(op));
    if (preview.outcome !== "ready") throw new Error("refused");
    const applied = await demo.applyStep("demo-atlas", preview.nonce, { by: "you" });
    if (applied.outcome !== "applied") throw new Error(applied.outcome);
    expect(appOutcomes(op, applied.result.after, applied.result.output).filter((o) => o.outcome !== "updated").map((o) => o.item.id)).toEqual(["Spotify.Spotify"]);
    const after = await demo.appUpdates!("demo-atlas");
    expect(after.kind === "done" && after.read.apps.map((a) => a.id)).toEqual(["Spotify.Spotify", "AnyDesk.AnyDesk"]);
    await demo.undoStep("demo-atlas", applied.undo.id);
    const back = await demo.appUpdates!("demo-atlas");
    expect(back.kind === "done" && back.read.apps.length).toBe(14);
  });

  it("gives D:\\Photos to your account, and refuses a folder that's already yours", async () => {
    DemoClient.pace = 0;
    const demo = new DemoClient();
    const p = await demo.previewStep("demo-atlas", step({ name: "folderAccess", path: "D:\\Photos" }));
    expect(p.outcome).toBe("ready");
    const again = await demo.previewStep("demo-atlas", step({ name: "folderAccess", path: "C:\\Projects" }));
    expect(again.outcome === "refused" && again.verdict.refused).toMatch(/already has Full control/);
  });

  it("adds a folder to Atlas's PATH and turns on a feature until a restart", async () => {
    DemoClient.pace = 0;
    const demo = new DemoClient();
    const p = await demo.previewStep("demo-atlas", step({ name: "userPath", folder: "C:\\Tools\\ffmpeg\\bin" }));
    if (p.outcome !== "ready") throw new Error("refused");
    await demo.applyStep("demo-atlas", p.nonce, { by: "you" });
    const f = await demo.previewStep("demo-atlas", step({ name: "windowsFeature", feature: "sandbox", on: true }));
    if (f.outcome !== "ready") throw new Error("refused");
    await demo.applyStep("demo-atlas", f.nonce, { by: "you" });
    const r = await demo.devSetup!("demo-atlas");
    if (r.kind !== "done") throw new Error("no read");
    expect(r.read.path?.user.at(-1)).toEqual({ folder: "C:\\Tools\\ffmpeg\\bin", exists: true });
    expect(r.read.features?.find((x) => x.id === "sandbox")?.state).toBe("onAfterRestart");
    const missing = await demo.previewStep("demo-atlas", step({ name: "userPath", folder: "C:\\Nope\\bin" }));
    expect(missing.outcome === "refused" && missing.verdict.refused).toMatch(/isn't there/);
  });

  it("has no WSL on Pebble, and no Hyper-V on its Home edition", async () => {
    DemoClient.pace = 0;
    const demo = new DemoClient();
    const r = await demo.devSetup!("demo-pebble");
    expect(r.kind === "done" && r.read.wsl?.installed).toBe(false);
    const h = await demo.previewStep("demo-pebble", step({ name: "windowsFeature", feature: "hyperv", on: true }));
    expect(h.outcome === "refused" && h.verdict.refused).toMatch(/Home/);
  });
});
