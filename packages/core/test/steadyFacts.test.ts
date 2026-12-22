// The same fact said the same way wherever it shows, and nothing flagged on a PC that's fine.
import { describe, expect, it } from "vitest";
import { boardDriveGen, buildPC, devicesSummary, deviceFindings, driveLink, drivesNow, emptyAlertState, partByPart, pointWhen, readyRows, readyVerdict, restartWhen, stepAlerts, worthKnowing, type Device, type Inventory, type Sensor, type Snapshot } from "../src";
import { DemoClient, fixtures } from "../src/demo";

const now = Date.parse("2026-12-22T14:00:00Z");
const s = (id: string, hw: Sensor["hw"], hwName: string, type: Sensor["type"], name: string, value: number): Sensor => ({ id, hw, hwName, type, name, value, min: 0, max: value });
const CARD = fixtures.atlas.inv.gpus.find((g) => !g.integrated)!.name;
const snap = (gpuLoad: number, game: string | null, extra: Sensor[] = []): Snapshot => ({
  at: now, elevated: true, game, sensors: [s("/cpu/t", "cpu", "x", "temperature", "Core (Tctl/Tdie)", 60), s("/cpu/l", "cpu", "x", "load", "CPU Total", 35), s("/gpu/t", "gpu", CARD, "temperature", "GPU Core", 71), s("/gpu/l", "gpu", CARD, "load", "GPU Core", gpuLoad), ...extra],
});

describe("resting or playing", () => {
  const busy = (x: Snapshot) => { const pc = buildPC(fixtures.atlas.inv, x, null); return { now: partByPart(pc, [], now).busyNow, tile: pc.stats!.find((t) => t.label === "GPU")!.note }; };
  it("counts a game in front, however light it runs, as the history does", () => {
    expect(busy(snap(64, "Counter-Strike 2"))).toEqual({ now: true, tile: "in Counter-Strike 2" });
    // A full-screen tool that leaves the card idle, or Windows' lock screen, is no game: here, in the tile and in history.
    expect(busy(snap(2, "Slideshow"))).toEqual({ now: false, tile: "2% busy" });
    expect(busy(snap(64, "LockApp.exe"))).toEqual({ now: false, tile: "64% busy" });
    expect(busy(snap(90, null)).now).toBe(true);
  });
});

describe("the graphics card's fans", () => {
  it("gives the card the fastest of its fans, the figure the list of fans leads with", () => {
    const pc = buildPC(fixtures.atlas.inv, snap(64, null, [s("/gpu/f1", "gpu", CARD, "fan", "GPU Fan 1", 2391), s("/gpu/f2", "gpu", CARD, "fan", "GPU Fan 2", 2479)]), null);
    expect(pc.parts!.gpu.fan).toBe(2479);
    expect(Math.max(...pc.fans!.filter((f) => f.card).map((f) => f.rpm))).toBe(2479);
  });
});

describe("a laptop's battery", () => {
  const comet = fixtures.comet.inv;
  it("shows its charge between Home's live readings, not its wear", async () => {
    const pc = (await new DemoClient().machines()).find((p) => p.id === "demo-comet")!;
    expect(pc.stats!.find((t) => t.label === "Battery")).toEqual({ label: "Battery", value: Math.round(pc.battery!.level!), unit: "%", note: "Plugged in" });
  });
  it("never holds more than all of its first charge", () => {
    const pc = buildPC({ ...comet, battery: { designWh: 73, fullWh: 75.4 } }, null, null);
    expect(pc.parts!.battery.specs).toContainEqual(["Capacity now", "75.4 Wh of 73 Wh (100%)"]);
  });
});

describe("a healthy PC isn't flagged", () => {
  const full = (label: string, sizeGb: number, freeGb: number): Inventory => ({ ...fixtures.forge.inv, volumes: [...fixtures.forge.inv.volumes, { letter: "E:", label, sizeGb, freeGb, disk: 0 }] });
  const flags = (inv: Inventory) => ({
    issues: buildPC(inv, null, null).issues!.filter((i) => i.id === "vol-E:").map((i) => i.body),
    alerts: stepAlerts(emptyAlertState(), { inv, snap: null, history: [], now }).alerts.filter((a) => a.id === "drive-full:E:").map((a) => a.detail),
  });
  it("for the maker's recovery partition, which is full by design", () => {
    for (const label of ["RECOVERY", "HP_RECOVERY", "Recovery Image", "WINRETOOLS"]) expect(flags(full(label, 14.2, 1.3))).toEqual({ issues: [], alerts: [] });
    // A big drive someone named Recovery is theirs, and another drive running out is about its files, not about Windows.
    expect(flags(full("Recovery", 931, 20)).issues).toHaveLength(1);
    const games = flags(full("Games", 931, 20));
    expect(games.issues).toEqual(["20 GB free of 931 GB. New files, and updates to games and apps on it, may soon not fit."]);
    expect(games.alerts).toEqual(games.issues);
  });

  it("for a PCIe 4.0 drive on a board whose slots all run 3.0", () => {
    const link = { lanes: 4, maxLanes: 4, gen: 3, maxGen: 4 };
    expect(driveLink(link, "FireCuda", undefined, 3)).toEqual({ text: "PCIe 3.0 x4", top: true });
    expect(driveLink(link, "FireCuda").slow).toBeDefined();
    // Fewer lanes than it can use is still worth saying.
    expect(driveLink({ ...link, lanes: 2 }, "FireCuda", undefined, 3).slow).toMatchObject({ now: "x2", best: "x4" });
    const gen = (model: string) => boardDriveGen({ model, items: [] });
    expect(["Z370-A PRO (MS-7B48)", "PRIME B450M-A", "B360 GAMING PLUS", "TUF GAMING X570-PLUS", "Z690-A", "B550M PRO-VDH", "PRIME Z390-P"].map(gen)).toEqual([3, 3, 3, undefined, undefined, undefined, 3]);
    const pc = buildPC(fixtures.forge.inv, null, null);
    expect(drivesNow(pc.drives!, { model: "Z370-A PRO (MS-7B48)", source: "estimated", items: [] } as never).filter((d) => d.link?.slow)).toEqual([]);
  });

  it("for HDR left off, or a screen under its best rate: worth knowing, as Home has it", () => {
    const screen: Device = { id: "m", kind: "monitor", name: "LG", refreshHz: 60, maxRefreshHz: 165, hdr: "off" } as Device;
    const found = deviceFindings([screen]);
    expect(found.map((f) => f.what)).toEqual(["refresh", "hdr"]);
    expect(found.every(worthKnowing)).toBe(true);
    expect(devicesSummary(found)).toBe("Nothing needs a look");
  });

  it("for variable refresh rate on a screen that may not have it", () => {
    const rows = (dx: string) => readyRows({ read: { hags: 2, dx, capture: 0, history: 0, policy: null, build: 26100 }, gameMode: true, plans: undefined, displays: [], kind: "tower" });
    const off = rows("SwapEffectUpgradeEnable=1;VRROptimizeEnable=0;");
    expect(off.filter((r) => !r.ready).map((r) => r.id)).toEqual(["vrr"]);
    expect(readyVerdict(off).tone).toBe("ok");
    // It's still listed with its change, and counted once it's on.
    expect(off.find((r) => r.id === "vrr")!.step).toBeDefined();
    expect(readyVerdict(rows("SwapEffectUpgradeEnable=1;VRROptimizeEnable=1;")).total).toBe(readyVerdict(off).total + 1);
  });
});

describe("one clock", () => {
  it("writes the restart hours and restore points on the viewer's own clock", () => {
    const time = (h: number, m = 0) => new Date(2026, 11, 22, h, m).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    expect(restartWhen({ checkedAt: 0, waiting: [], hidden: [], recent: [], activeHours: { start: 8, end: 17 } })).toContain(`after ${time(17)} and before ${time(8)}`);
    expect(pointWhen(new Date(2026, 11, 22, 14, 2).getTime(), new Date(2026, 11, 22, 20).getTime())).toBe(`Today ${time(14, 2)}`);
  });
});
