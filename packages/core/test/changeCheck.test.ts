import { describe, expect, it } from "vitest";
import { appCommand, checkChange, cleanEvents, deviceCommand, driverCommand, recipeCommand, recipeOf, serviceCommand, type Change, type Command, type RawEvent } from "../src";

const MIN = 60_000, H = 60 * MIN, D = 24 * H;
const at = Date.parse("2026-11-20T12:00:00Z");

function change(cmd: Command, extra: Partial<Change> = {}): Change {
  return { id: "c1", machineId: "pc", at: new Date(at).toISOString(), title: "t", by: "you", status: "applied", why: "", diff: [], result: "", tier: 2, applied: [{ step: { kind: "command", cmd }, undo: {}, rows: [] }], ...extra } as unknown as Change;
}

const ev = (t: number, source: string, id: number, level: RawEvent["level"], facts?: Record<string, string>, log: RawEvent["log"] = "System"): RawEvent =>
  ({ t, log, source, id, level, message: "", ...(facts && { facts }) });
const check = (c: Change, raw: RawEvent[], now: number) => checkChange(c, cleanEvents(raw, 1000), now);

const spooler = change(serviceCommand({ name: "Spooler", startType: "disabled" }) as Command);
const theme = change(recipeCommand({ kind: "recipe", id: "darkMode", params: { [Object.keys(recipeOf("darkMode")!.params)[0]]: "dark" } }) as Command);
const blueScreen = (t: number) => [
  ev(t, "Microsoft-Windows-WER-SystemErrorReporting", 1001, "error"),
  ev(t - MIN, "Microsoft-Windows-Kernel-Power", 41, "critical"),
];
const scm = (t: number, service: string, id = 7031) => ev(t, "Service Control Manager", id, "error", { service });

describe("checking a change in Windows' logs", () => {
  it("keeps watching for a week when nothing has turned up, then says it's clear", () => {
    expect(check(spooler, [], at + 2 * D)).toEqual({ status: "watching", text: "No trouble in Windows' logs so far; Rig keeps checking for a week.", lines: [] });
    expect(check(spooler, [], at + 8 * D)).toEqual({ status: "clear", text: "No trouble in Windows' logs in the week after this change.", lines: [] });
  });

  it("counts a service Rig changed failing, by its name in any case, and not another service's failures", () => {
    const got = check(spooler, [scm(at + H, "spooler"), scm(at + 2 * D, "Spooler", 7000), scm(at + 3 * H, "Steam Client Service"), scm(at - H, "Spooler")], at + 3 * D);
    expect(got).toEqual({ status: "trouble", text: "Windows logged trouble after this change. Undo puts it back.", lines: ["The Spooler service failed twice since this change."] });
    // A service starting or stopping on its own isn't a failure.
    expect(check(spooler, [ev(at + H, "Service Control Manager", 7036, "info", { service: "Spooler", state: "stopped" })], at + 3 * D).status).toBe("watching");
  });

  it("knows a service Rig changed by the display name Windows gives it when its start type changes", () => {
    const startType = ev(at + MIN, "Service Control Manager", 7040, "info", { service: "Print Spooler", was: "auto start", now: "disabled", key: "Spooler" });
    expect(check(spooler, [startType, scm(at + H, "Print Spooler", 7034)], at + 3 * D).lines).toEqual(["The Spooler service failed once since this change."]);
    expect(check(spooler, [scm(at + H, "Print Spooler", 7034)], at + 3 * D).status).toBe("watching");
  });

  it("counts a device Rig turned on failing to start", () => {
    const id = "USB\\VID_046D&PID_C52B\\5&1A2B3C&0&2";
    const c = change(deviceCommand({ instanceId: id, enabled: true }) as Command);
    const failed = (t: number, device: string) => ev(t, "Microsoft-Windows-Kernel-PnP", 411, "error", { device, status: "0xC0000001" });
    expect(check(c, [failed(at + 10 * MIN, id), failed(at + D, "PCI\\VEN_10DE&DEV_2684\\4&1")], at + 2 * D).lines).toEqual(["The device failed to start once since this change."]);
    // Kernel-PnP 219 gives the device's id as its DriverName.
    expect(check(c, [ev(at + H, "Microsoft-Windows-Kernel-PnP", 219, "warning", { driver: id.toLowerCase(), status: "0xC0000365" })], at + 2 * D).lines).toEqual(["The device failed to start once since this change."]);
  });

  it("counts device and driver failures in the day after a driver install, and no later", () => {
    const c = change(driverCommand({ inf: "C:\\Drivers\\Realtek\\rt640x64.inf", catalog: "C:\\Drivers\\Realtek\\rt640x64.cat" }) as Command);
    const got = check(c, [
      ev(at + 5 * MIN, "Microsoft-Windows-UserPnp", 20001, "info", { device: "PCI\\VEN_10EC&DEV_8125\\01", status: "0xE0000203" }),
      ev(at + 6 * MIN, "Microsoft-Windows-UserPnp", 20001, "info", { device: "PCI\\VEN_10EC&DEV_8125\\01", status: "0x00000000" }),
      ev(at + 2 * H, "Microsoft-Windows-Kernel-PnP", 411, "error", { device: "PCI\\VEN_10EC&DEV_8125\\01", status: "0xC0000001" }),
      ev(at + 2 * D, "Microsoft-Windows-Kernel-PnP", 411, "error", { device: "PCI\\VEN_10EC&DEV_8125\\01", status: "0xC0000001" }),
    ], at + 3 * D);
    expect(got.lines).toEqual(["2 device or driver failures in the day after this change."]);
    expect(check(theme, [ev(at + 2 * H, "Microsoft-Windows-Kernel-PnP", 411, "error", { device: "PCI\\VEN_1\\1" })], at + 3 * D).status).toBe("watching");
  });

  it("counts a failed app install in the hour after an app change, and not a good one or a later one", () => {
    const c = change(appCommand({ id: "Mozilla.Firefox", action: "install", source: "winget" }) as Command);
    const msi = (t: number, status: string) => ev(t, "MsiInstaller", 1033, "info", { app: "Mozilla Firefox", version: "128.0.3", status }, "Application");
    expect(check(c, [msi(at + 4 * MIN, "1603"), msi(at + 30 * MIN, "0"), msi(at + 2 * H, "1603")], at + D).lines).toEqual(["1 app install failed in the hour after this change."]);
    expect(check(c, [msi(at + 4 * MIN, "0")], at + D).status).toBe("watching");
  });

  it("names serious incidents that came clearly more often since the change than before it, and leaves out app crashes", () => {
    const raw = [
      ...blueScreen(at + D), ...blueScreen(at + 3 * D),
      ev(at - 2 * D, "Display", 4101, "warning"), ev(at + 2 * D, "Display", 4101, "warning"),
      ev(at + 4 * D, "Application Error", 1000, "error", undefined, "Application"), ev(at + 5 * D, "Application Error", 1000, "error", undefined, "Application"),
      ev(at - 3 * D, "Microsoft-Windows-Kernel-Power", 41, "critical"), ev(at + 4 * D + 3 * H, "Microsoft-Windows-Kernel-Power", 41, "critical"), ev(at + 5 * D + 3 * H, "Microsoft-Windows-Kernel-Power", 41, "critical"), ev(at + 6 * D, "Microsoft-Windows-Kernel-Power", 41, "critical"),
    ];
    expect(check(theme, raw, at + 6 * D + H)).toEqual({
      status: "trouble",
      text: "Windows logged trouble after this change. Undo puts it back.",
      lines: ["2 blue screens since this change, none in the week before.", "3 sudden shutdowns since this change, 1 in the weeks before."],
    });
  });

  it("doesn't blame a change for a PC that already turned off by itself before it", () => {
    const off = (days: number) => ev(at + days * D, "Microsoft-Windows-Kernel-Power", 41, "critical");
    // Once in the week before and twice since, or none that week but two in the month: the PC's own trouble, going on.
    expect(check(theme, [off(-2), off(1), off(3)], at + 4 * D).status).toBe("watching");
    expect(check(theme, [off(-20), off(-12), off(2)], at + 4 * D).status).toBe("watching");
    expect(check(theme, [off(-20), off(-12), off(-5), off(1), off(2), off(3)], at + 8 * D).status).toBe("clear");
    // Clearly more than in all the weeks before still says so.
    expect(check(theme, [off(-20), off(1), off(2), off(3)], at + 4 * D).lines).toEqual(["3 sudden shutdowns since this change, 1 in the weeks before."]);
  });

  it("looks only at the week after a change", () => {
    expect(check(theme, blueScreen(at + 8 * D), at + 9 * D)).toMatchObject({ status: "clear", lines: [] });
  });

  it("stops at the Windows update that put the change back, and says so once it's clear", () => {
    const drifted = { ...theme, drift: { at: new Date(at + 2 * D).toISOString(), build: "26100.2894", steps: [] } } as Change;
    expect(check(drifted, blueScreen(at + 3 * D), at + 4 * D)).toEqual({ status: "clear", text: "No trouble in Windows' logs while this change was in place.", lines: [] });
    expect(check(drifted, blueScreen(at + D), at + 4 * D).lines).toEqual(["1 blue screen since this change, none in the week before."]);
    const service = { ...spooler, drift: drifted.drift } as Change;
    expect(check(service, [scm(at + 3 * D, "Spooler")], at + 4 * D).status).toBe("clear");
  });

  it("puts the change's own failures before the incidents", () => {
    expect(check(spooler, [...blueScreen(at + D), scm(at + 2 * D, "Spooler")], at + 3 * D).lines).toEqual([
      "The Spooler service failed once since this change.",
      "1 blue screen since this change, none in the week before.",
    ]);
  });
});
