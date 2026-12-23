// Screens, keyboard and mouse, and Ready for games: what the helper's reads are cleaned to, what each native op keeps
// and what its card says before and after, the checklist's rows and verdict, and the demo's reads, changes and undo.
import { describe, expect, it } from "vitest";
import {
  checkStep, cleanInput, cleanScreens, directxValue, displayLine, inputLine, keyboardsLine, layoutBoxes, nativeRows, parseGameReady, placeProblem,
  readyForModel, readyRows, readyVerdict, schedulingOf, recipeCommand, removeProblem, screenNotes, sideOf, withDirectx, withDisplayChange, gameReadyScript, checkScript,
  type HelperStep, type ScreenInfo,
} from "../src/index";
import { DemoClient } from "../src/demo";

const lg: ScreenInfo = { name: "LG 27GP850", x: 0, y: 0, width: 2560, height: 1440, hz: 60, primary: true, scale: 100, scales: [100, 125, 150], recommended: 100, hdr: "off", modes: [{ width: 2560, height: 1440, rates: [165, 144, 60] }, { width: 1920, height: 1080, rates: [144, 60] }] };
const dell: ScreenInfo = { name: "Dell P2422H", x: 2560, y: 0, width: 1920, height: 1080, hz: 60, primary: false, scale: 100, scales: [100, 125], recommended: 100, hdr: null, modes: [{ width: 1920, height: 1080, rates: [60] }] };
const native = (op: Record<string, unknown>): HelperStep => ({ kind: "native", op } as HelperStep);

describe("screens", () => {
  it("reads the helper's answer as outside data, keeping only what fits", () => {
    const read = cleanScreens({ screens: [
      { ...lg, modes: [{ width: 1920, height: 1080, rates: [60] }, { width: 2560, height: 1440, rates: [60, 165, 165, 9999] }], scale: 130, scales: [100, 130, 125] },
      { name: "\u0007bad", x: 0, y: 0, width: 100, height: 100, hz: 60 },
      { name: "LG 27GP850", x: 1, y: 1, width: 1920, height: 1080, hz: 60 },
    ] });
    expect(read.screens).toHaveLength(1);
    const s = read.screens[0];
    // Biggest first, fastest first, no rate Windows couldn't give, and only scales Windows offers.
    expect(s.modes.map((m) => [m.width, m.rates])).toEqual([[2560, [165, 60]], [1920, [60]]]);
    expect(s.scale).toBeNull();
    expect(s.scales).toEqual([100, 125]);
    expect(cleanScreens(null).screens).toEqual([]);
  });

  it("says where a screen sits and finds what's worth a look", () => {
    expect(sideOf(dell, lg)).toBe("right");
    expect(sideOf(lg, dell)).toBe("left");
    expect(sideOf({ ...dell, x: 3000 }, lg)).toBe("apart");
    expect(screenNotes(lg).map((n) => n.text)).toEqual(["Runs at 60 Hz, but can do 165 Hz."]);
    expect(screenNotes({ ...dell, width: 1280, height: 720 })[0].text).toBe("Runs at 1280 × 720, but it's made for 1920 × 1080, so it looks soft.");
    const { boxes, height } = layoutBoxes([lg, dell], 560);
    expect(boxes[0].x).toBeLessThan(boxes[1].x);
    expect(boxes[0].w / boxes[1].w).toBeCloseTo(2560 / 1920, 5);
    expect(height).toBeGreaterThan(0);
  });

  it("keeps the main screen at the top-left when one becomes main or moves", () => {
    const main = withDisplayChange([lg, dell], { name: "display", screen: "Dell P2422H", set: "main" });
    expect(main.map((s) => [s.name, s.x, s.y, s.primary])).toEqual([["LG 27GP850", -2560, 0, false], ["Dell P2422H", 0, 0, true]]);
    const left = withDisplayChange([lg, dell], { name: "display", screen: "Dell P2422H", set: "place", beside: "LG 27GP850", side: "left" });
    expect(left.map((s) => [s.name, s.x])).toEqual([["LG 27GP850", 0], ["Dell P2422H", -1920]]);
    expect(sideOf(left[1], left[0])).toBe("left");
    const third: ScreenInfo = { ...dell, name: "Third", x: -1920 };
    expect(placeProblem([lg, dell, third], "Dell P2422H", "LG 27GP850", "left")).toBe("It would lie over Third. Move Third first.");
    expect(placeProblem([lg, dell, third], "Dell P2422H", "LG 27GP850", "below")).toBeNull();
  });

  it("is a green change Rig puts back exactly, keeping only Rig's own fields", () => {
    const v = checkStep(native({ name: "display", screen: "LG 27GP850", set: "mode", width: 2560, height: 1440, hz: 165, script: "x" }));
    expect(v).toMatchObject({ status: "allowed", tier: 1, admin: false });
    expect(v.status === "allowed" && v.reasons[0]).toMatch(/goes back by itself after 15 seconds unless you choose Keep/);
    for (const bad of [{ set: "scale", scale: 130 }, { set: "hdr", hdr: "auto" }, { set: "place", beside: "LG 27GP850", side: "left" }, { set: "rotate" }, { set: "mode", width: 2560, height: 1440, hz: 5 }]) {
      expect(checkStep(native({ name: "display", screen: "LG 27GP850", ...bad })).status, JSON.stringify(bad)).toBe("refused");
    }
  });

  it("shows each change as the screen's value before and after, in plain words", () => {
    const mode = { name: "display", screen: "LG 27GP850", set: "mode", width: 2560, height: 1440, hz: 165 } as const;
    expect(nativeRows(mode, "2560x1440@60")).toEqual([["LG 27GP850 resolution", "2560 × 1440 at 60 Hz", "2560 × 1440 at 165 Hz"]]);
    expect(nativeRows(mode, "2560x1440@60", "2560x1440@165")).toEqual([["LG 27GP850 resolution", "2560 × 1440 at 60 Hz", "2560 × 1440 at 165 Hz"]]);
    expect(nativeRows({ name: "display", screen: "LG 27GP850", set: "hdr", hdr: "on" }, "HDR off")).toEqual([["LG 27GP850 HDR", "Off", "On"]]);
    expect(nativeRows({ name: "display", screen: "Dell P2422H", set: "place", beside: "LG 27GP850", side: "left" }, "right of LG 27GP850")).toEqual([["Where Dell P2422H sits", "Right of LG 27GP850", "Left of LG 27GP850"]]);
    expect(displayLine({ name: "display", screen: "Dell P2422H", set: "main" }, [lg, dell])).toBe("Main: LG 27GP850");
  });
});

describe("keyboard and mouse", () => {
  it("reads the helper's answer as outside data", () => {
    const r = cleanInput({ keyboards: [{ id: "0409:00000409", language: "English (United States)", layout: "US" }, { id: "nope" }, { id: "0411:{03B5835F-F03C-411B-9CE2-AA23E1171E36}{A76C93D9-5523-4E90-AAFA-4DB112F9AC76}", language: "Japanese", layout: "Input method" }], hotkey: "altShift", pointerSpeed: 25, textSize: 150, precision: true });
    expect(r.keyboards.map((k) => k.id)).toEqual(["0409:00000409", "0411:{03B5835F-F03C-411B-9CE2-AA23E1171E36}{A76C93D9-5523-4E90-AAFA-4DB112F9AC76}"]);
    expect(r.pointerSpeed).toBeNull();
    expect(r.textSize).toBe(150);
    expect(removeProblem({ ...r, keyboards: r.keyboards.slice(0, 1) }, "0409:00000409")).toBe("It's the only keyboard, and Windows needs one to type with.");
  });

  it("is a green change for each setting, with the keyboard removed shown by name", () => {
    expect(checkStep(native({ name: "input", set: "removeKeyboard", keyboard: "0809:00000809" }))).toMatchObject({ status: "allowed", tier: 1, admin: false });
    expect(checkStep(native({ name: "input", set: "hotkey", key: "grave" })).status).toBe("refused");
    expect(checkStep(native({ name: "input", set: "pointerSpeed", value: 0 })).status).toBe("refused");
    const line = inputLine({ name: "input", set: "removeKeyboard", keyboard: "0809:00000809" }, { keyboards: [{ id: "0409:00000409", language: "English (United States)", layout: "US" }, { id: "0809:00000809", language: "English (United Kingdom)", layout: "United Kingdom" }], hotkey: "altShift", pointerSpeed: 10, precision: false, repeatDelay: 1, repeatRate: 31, cursorSize: 1, textSize: 100 });
    expect(keyboardsLine(line)).toHaveLength(2);
    expect(nativeRows({ name: "input", set: "removeKeyboard", keyboard: "0809:00000809" }, line)).toEqual([["Keyboards", "English (United States) · US, English (United Kingdom)", "English (United States) · US"]]);
    expect(nativeRows({ name: "input", set: "hotkey", key: "none" }, "altShift")).toEqual([["Keys that switch keyboards", "Left Alt + Shift", "Off"]]);
    expect(nativeRows({ name: "input", set: "repeat", delay: 0, rate: 31 }, "1/31")).toEqual([["Key repeat", "Wait 500 ms, speed 31 of 31", "Wait 250 ms, speed 31 of 31"]]);
  });
});

describe("Ready for games", () => {
  it("changes one key of DirectX's settings and keeps the rest", () => {
    expect(withDirectx("AutoHDREnable=2097;VRROptimizeEnable=0;", "vrr", true)).toBe("AutoHDREnable=2097;VRROptimizeEnable=1;");
    expect(withDirectx(null, "windowedGames", true)).toBe("SwapEffectUpgradeEnable=1;");
    expect(directxValue("SwapEffectUpgradeEnable=0;", "windowedGames")).toBe(false);
    expect(directxValue("", "vrr")).toBeNull();
    expect(checkStep(native({ name: "directx", setting: "vrr", on: true }))).toMatchObject({ status: "allowed", tier: 1 });
    expect(checkStep(native({ name: "directx", setting: "AutoHDREnable", on: true })).status).toBe("refused");
    expect(nativeRows({ name: "directx", setting: "vrr", on: true }, "not set")).toEqual([["Variable refresh rate", "Not set (Windows decides)", "On"]]);
  });

  it("reads with one script that only looks, and needs the whole of it", () => {
    expect(checkScript(gameReadyScript, "read")).toMatchObject({ status: "allowed", tier: 0 });
    expect(parseGameReady("hags=2\ndx=VRROptimizeEnable=1;\nhistory=1")).toBeNull();
    expect(parseGameReady("hags=2\ndx=VRROptimizeEnable=1;\nhistory=1\nbuild=26100\nend=1")).toEqual({ hags: 2, dx: "VRROptimizeEnable=1;", capture: null, history: 1, policy: null, build: 26100 });
  });

  it("lists each setting with now → suggested and its change, and counts what's ready", () => {
    const rows = readyRows({
      read: { hags: null, dx: null, capture: 1, history: 1, policy: null, build: 26100, scheduling: { supported: true, on: false } }, gameMode: true,
      plans: [{ guid: "b", name: "Balanced", active: true }, { guid: "h", name: "High performance", active: false }],
      displays: [{ name: "LG 27GP850", refreshHz: 60, maxRefreshHz: 165 }], kind: "tower",
    });
    expect(rows.map((r) => [r.name, r.now, r.suggest ?? null, r.ready])).toEqual([
      ["Game Mode", "On", null, true],
      ["Hardware-accelerated GPU scheduling", "Off", "On", false],
      ["Optimizations for windowed games", "Not set", "On", false],
      ["Variable refresh rate", "Not set", "On", false],
      ["Game Bar captures", "Recording all the time", "Only when you ask", false],
      ["Power plan", "Balanced", null, true],
      ["Refresh rate", "60 Hz", "165 Hz", false],
    ]);
    expect(rows.find((r) => r.id === "hags")!.step).toEqual({ kind: "recipe", id: "hags", params: { state: "on" } });
    expect(rows.find((r) => r.id === "vrr")!.step).toEqual({ kind: "native", op: { name: "directx", setting: "vrr", on: true } });
    expect(rows.find((r) => r.id === "refresh")!.step).toEqual({ kind: "fix", call: { kind: "display.refreshRate", display: "LG 27GP850", hz: 165 } });
    expect(readyVerdict(rows)).toMatchObject({ ready: 2, total: 6, headline: "Ready for games: 2 of 6", tone: "look" });
    // Power saver is the one plan that isn't ready; on Windows 10 windowed games isn't a setting.
    const saver = readyRows({ read: { hags: 2, dx: "SwapEffectUpgradeEnable=1;VRROptimizeEnable=1;", capture: 0, history: null, policy: null, build: 19045 }, gameMode: true, plans: [{ guid: "s", name: "Power saver", active: true }, { guid: "b", name: "Balanced", active: false }], displays: [], kind: "laptop" });
    expect(saver.map((r) => r.id)).toEqual(["gameMode", "hags", "vrr", "captures", "powerPlan"]);
    expect(saver.find((r) => r.id === "powerPlan")).toMatchObject({ ready: false, suggest: "Balanced" });
  });

  it("starts with what some games won't start without: Secure Boot and the security chip, and where to turn them on", () => {
    const rows = (secureBoot: "on" | "off" | "legacy" | "unknown", tpm: "on" | "off" | "none" | "unknown", kind: "tower" | "laptop" = "tower") => readyRows({
      read: { hags: null, dx: null, capture: 0, history: null, policy: null, build: 26100 }, gameMode: true, displays: [], plans: undefined, kind,
      firmware: { secureBoot, tpm, virtualization: "on", bootMode: "UEFI", driveEncryption: "off" },
    });
    const off = rows("off", "none");
    expect(off.slice(0, 2)).toMatchObject([
      { id: "secureBoot", now: "Off", suggest: "On", ready: false, open: { go: "pc", part: "motherboard", tab: "bios" } },
      { id: "tpm", now: "Off, or not there", suggest: "On", ready: false },
    ]);
    // Rig changes neither: each is only a way to the BIOS card, never a step to run.
    expect(off.slice(0, 2).every((r) => !r.step)).toBe(true);
    expect(rows("on", "on").slice(0, 2)).toMatchObject([{ id: "secureBoot", now: "On", ready: true }, { id: "tpm", ready: true }]);
    expect(rows("legacy", "on")[0].note).toContain("older BIOS mode");
    expect(rows("unknown", "unknown")[0].id).toBe("gameMode");
    // A laptop has no motherboard page to open.
    expect(rows("off", "off", "laptop")[0].open).toBeUndefined();
  });

  // An RTX 3070 on a current driver has it on with no HwSchMode in the registry: Rig said "Not set" and suggested turning it on.
  it("says what the graphics card does now, never off just because Windows' registry has no value", () => {
    const row = (hags: number | null, scheduling: { supported: boolean; on: boolean } | null | undefined) => {
      const rows = readyRows({ read: { hags, dx: null, capture: 0, history: null, policy: null, build: 26100, scheduling }, gameMode: true, plans: undefined, displays: [], kind: "tower" });
      return { r: rows.find((x) => x.id === "hags"), v: readyVerdict(rows), said: readyForModel(rows) };
    };
    expect(row(null, { supported: true, on: true }).r).toMatchObject({ now: "On", ready: true });
    expect(row(null, { supported: true, on: true }).r!.suggest).toBeUndefined();
    expect(row(null, { supported: true, on: false }).r).toMatchObject({ now: "Off", ready: false, suggest: "On" });
    // Asked for, and waiting for the restart it needs.
    expect(row(2, { supported: true, on: false }).r).toMatchObject({ now: "On after a restart", ready: true });
    expect(row(1, { supported: true, on: true }).r).toMatchObject({ now: "Off after a restart", ready: false, suggest: "On" });
    // Windows doesn't say: no suggestion, and it isn't counted against the PC.
    const unknown = row(null, null);
    expect(unknown.r).toMatchObject({ now: "Rig can't tell", maybe: true });
    expect(unknown.r!.step).toBeUndefined();
    expect(unknown.said).toContain("Hardware-accelerated GPU scheduling: Rig can't tell;");
    // A card that can't isn't asked to.
    expect(row(null, { supported: false, on: false }).r).toBeUndefined();
    expect(schedulingOf([{ integrated: true, scheduling: { supported: false, on: false } }, { integrated: false, scheduling: { supported: true, on: true } }])).toEqual({ supported: true, on: true });
    expect(schedulingOf([{ integrated: false }])).toBeNull();
  });

  it("turns GPU scheduling on with a recipe that needs admin rights and a restart", () => {
    const cmd = recipeCommand({ kind: "recipe", id: "hags", params: { state: "on" } });
    expect(typeof cmd !== "string" && cmd.run).toContain("-Name 'HwSchMode' -Type DWord -Value 2");
    expect(checkStep({ kind: "recipe", id: "hags", params: { state: "on" } })).toMatchObject({ status: "allowed", tier: 2, admin: true });
  });
});

describe("the demo", () => {
  it("reads Atlas's screens, applies a refresh rate with the keep guard, reads it back, and undoes it", async () => {
    const pace = DemoClient.pace;
    DemoClient.pace = 0;
    try {
      const c = new DemoClient();
      const read = await c.screens!("demo-atlas");
      expect(read.screens.map((s) => [s.name, s.x, s.hz, s.primary, s.hdr])).toEqual([["LG 27GP850", 0, 60, true, "off"], ["Dell P2422H", 2560, 60, false, null]]);
      const step = native({ name: "display", screen: "LG 27GP850", set: "mode", width: 2560, height: 1440, hz: 165 });
      const preview = await c.previewStep!("demo-atlas", step);
      expect(preview).toMatchObject({ outcome: "ready", read: "2560x1440@60" });
      if (preview.outcome !== "ready") throw new Error();
      const applied = await c.applyStep!("demo-atlas", preview.nonce, { by: "you" });
      if (applied.outcome !== "applied") throw new Error(applied.outcome);
      expect(applied.result.after).toBe("2560x1440@165");
      expect(applied.result.keep).toMatchObject({ id: applied.undo.id, seconds: 15 });
      expect((await c.screens!("demo-atlas")).screens[0].hz).toBe(165);
      expect(await c.keepScreenChange!("demo-atlas", applied.undo.id)).toBe("kept");
      expect(await c.undoStep!("demo-atlas", applied.undo.id)).toMatchObject({ outcome: "undone", printed: "2560x1440@60" });
      expect((await c.screens!("demo-atlas")).screens[0].hz).toBe(60);
      // A refusal the helper would give: a scale the screen doesn't offer.
      expect(await c.previewStep!("demo-atlas", native({ name: "display", screen: "Dell P2422H", set: "scale", scale: 150 }))).toMatchObject({ outcome: "refused" });
    } finally { DemoClient.pace = pace; }
  });

  it("removes Atlas's second keyboard and turns GPU scheduling on, each read back", async () => {
    const pace = DemoClient.pace;
    DemoClient.pace = 0;
    try {
      const c = new DemoClient();
      expect((await c.inputSettings!("demo-atlas")).keyboards).toHaveLength(2);
      const p = await c.previewStep!("demo-atlas", native({ name: "input", set: "removeKeyboard", keyboard: "0809:00000809" }));
      if (p.outcome !== "ready") throw new Error();
      await c.applyStep!("demo-atlas", p.nonce, { by: "you" });
      expect((await c.inputSettings!("demo-atlas")).keyboards.map((k) => k.layout)).toEqual(["US"]);
      expect((await c.gameReady!("demo-atlas")).hags).toBeNull();
      const cmd = recipeCommand({ kind: "recipe", id: "hags", params: { state: "on" } });
      if (typeof cmd === "string") throw new Error(cmd);
      const h = await c.previewStep!("demo-atlas", { kind: "command", cmd });
      if (h.outcome !== "ready") throw new Error();
      await c.applyStep!("demo-atlas", h.nonce, { by: "you" });
      expect((await c.gameReady!("demo-atlas")).hags).toBe(2);
      expect((await c.gameReady!("demo-pebble"))).toMatchObject({ hags: 2, history: 0 });
    } finally { DemoClient.pace = pace; }
  });
});
