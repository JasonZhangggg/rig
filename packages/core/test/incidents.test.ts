import { describe, expect, it } from "vitest";
import { RIG_EVENT, cleanEvents, incidents, type RawEvent } from "../src";

const T0 = Date.UTC(2026, 11, 10, 20, 0);
const MIN = 60_000;
const ev = (min: number, source: string, id: number, level: RawEvent["level"], over: Partial<RawEvent> = {}): RawEvent =>
  ({ t: T0 + min * MIN, log: "System", source, id, level, message: "", ...over });
const blueScreenAtBoot = (min: number) => [
  ev(min, "Microsoft-Windows-WER-SystemErrorReporting", 1001, "error", { message: "The bugcheck was: 0x00000124 (0x0)." }),
  ev(min - 1, "Microsoft-Windows-Kernel-Power", 41, "critical"),
  ev(min - 1, "EventLog", 6008, "error"),
];
const reset = (min: number) => ev(min, "Display", 4101, "warning", { facts: { driver: "nvlddmkm" } });
const of = (raw: RawEvent[]) => incidents(cleanEvents(raw, 1000));

describe("incidents", () => {
  it("joins a blue screen with the restart events logged at the next boot", () => {
    const [one, ...rest] = of(blueScreenAtBoot(0));
    expect(rest).toEqual([]);
    expect(one.kind).toBe("blueScreen");
    expect(one.events.map((e) => e.id)).toEqual([41, 6008, 1001]);
    expect([one.start, one.end]).toEqual([T0 - MIN, T0]);
  });

  it("shows the hardware warnings in the half hour before a blue screen", () => {
    const [one] = of([
      ev(-10, "Microsoft-Windows-WHEA-Logger", 19, "warning", { facts: { errorSource: "1", bank: "5" } }),
      ev(-12, "Microsoft-Windows-WHEA-Logger", 19, "warning", { facts: { errorSource: "1", bank: "4" } }),
      ...blueScreenAtBoot(0),
    ]);
    expect(one.before).toEqual([{
      source: "Microsoft-Windows-WHEA-Logger", id: 19, kind: "hardware", level: "warning", count: 2, first: T0 - 12 * MIN, last: T0 - 10 * MIN, facts: { errorSource: "1", bank: "5" },
    }]);
  });

  it("reaches back to when Rig saw the PC stop, so the lead-up is what came before the crash", () => {
    const [one, ...rest] = of([
      ev(-200, "Microsoft-Windows-WHEA-Logger", 19, "warning"),
      ev(-180, "Rig recorder", RIG_EVENT.unclean, "critical"),
      ...blueScreenAtBoot(0),
    ]);
    expect(rest).toEqual([]);
    expect(one.kind).toBe("blueScreen");
    expect(one.start).toBe(T0 - 180 * MIN);
    expect(one.before).toMatchObject([{ source: "Microsoft-Windows-WHEA-Logger", id: 19, count: 1 }]);
  });

  it("shows a driver install before a graphics reset, with its facts", () => {
    const [one] = of([ev(-5, "Microsoft-Windows-UserPnp", 20001, "info", { facts: { driver: "nv_dispig.inf", version: "32.0.15.6094" } }), reset(0)]);
    expect(one.kind).toBe("driverReset");
    expect(one.before).toMatchObject([{ source: "Microsoft-Windows-UserPnp", id: 20001, kind: "change", level: "info", count: 1, facts: { driver: "nv_dispig.inf", version: "32.0.15.6094" } }]);
  });

  it("makes one incident of resets a few minutes apart, and of an app crash right after", () => {
    const list = of([reset(0), reset(3), reset(6), ev(7, "Application Error", 1000, "error", { log: "Application" })]);
    expect(list).toHaveLength(1);
    expect(list[0].kind).toBe("driverReset");
    expect(list[0].events.map((e) => e.id)).toEqual([4101, 4101, 4101, 1000]);
    expect(list[0].before).toEqual([]);
  });

  it("keeps apart what's further away, newest first", () => {
    const list = of([ev(-120, "Service Control Manager", 7031, "error", { facts: { service: "Spooler" } }), reset(0), ...blueScreenAtBoot(60)]);
    expect(list.map((i) => i.kind)).toEqual(["blueScreen", "driverReset"]);
    expect(list.every((i) => i.before.length === 0)).toBe(true);
  });

  it("never counts sleep, wake or starts as a lead-up", () => {
    const [one] = of([
      ev(-20, "Rig recorder", 1, "info"), ev(-15, "Microsoft-Windows-Kernel-General", 12, "info"), ev(-14, "User32", 1074, "info"),
      ev(-13, "Microsoft-Windows-Kernel-Boot", 27, "info"), reset(0),
    ]);
    expect(one.before).toEqual([]);
  });

  it("finds nothing in nothing", () => {
    expect(incidents([])).toEqual([]);
    expect(of([ev(0, "Service Control Manager", 7031, "error"), ev(1, "Microsoft-Windows-WHEA-Logger", 19, "warning")])).toEqual([]);
  });
});
