// Which driver caused a blue screen: the helper's read of each small dump, cleaned and counted, matched to the blue
// screen events Windows logged, and said in plain words.
import { describe, expect, it } from "vitest";
import { causeFacts, causeLine, causeWhat, cleanEvents, crashCausesView, dumpForEvent, eventDumpFile, makerWord, type CrashCausesRaw } from "../src";
import { DemoClient, demoEvents } from "../src/demo";

const NOW = Date.UTC(2026, 11, 21, 12);
const H = 3_600_000;
const nv = { file: "nvlddmkm.sys", by: "address", maker: "NVIDIA Corporation", version: "32.0.15.6590 built by: x", devices: ["PCI\\VEN_10DE&DEV_2783\\4&1"], signer: "Microsoft Windows Hardware Compatibility Publisher" };
const raw: CrashCausesRaw = {
  dumpSetting: 7,
  dumps: [
    { file: "122126-1-01.dmp", at: NOW - 2 * H, stopCode: "0x0000003B", cause: nv as never },
    { file: "121926-2-01.dmp", at: NOW - 50 * H, stopCode: "0x000000D1", cause: { ...nv, by: "value" } as never },
    { file: "121526-3-01.dmp", at: NOW - 140 * H, stopCode: "0x0000001A", cause: { file: "ntoskrnl.exe", by: "stack" } as never },
    { file: "121026-4-01.dmp", at: NOW - 260 * H, note: "Rig reads only 64-bit dumps" },
  ],
};

describe("crash dumps' likely drivers", () => {
  it("names the driver most dumps point at, and counts each across the dumps", () => {
    const v = crashCausesView(raw, NOW);
    expect(v.dumps.map((d) => [d.file, d.codeName, d.cause?.file ?? d.note])).toEqual([
      ["122126-1-01.dmp", "SYSTEM_SERVICE_EXCEPTION", "nvlddmkm.sys"],
      ["121926-2-01.dmp", "DRIVER_IRQL_NOT_LESS_OR_EQUAL", "nvlddmkm.sys"],
      ["121526-3-01.dmp", "MEMORY_MANAGEMENT", "ntoskrnl.exe"],
      ["121026-4-01.dmp", undefined, "Rig reads only 64-bit dumps"],
    ]);
    expect(v.top).toEqual({ file: "nvlddmkm.sys", what: "NVIDIA's graphics driver", count: 2, of: 4, devices: ["PCI\\VEN_10DE&DEV_2783\\4&1"] });
    expect(v.dumps[0].cause).toMatchObject({ version: "32.0.15.6590", count: 2, windows: false });
    expect(v.dumps[2].cause).toMatchObject({ what: "Windows itself", windows: true });
    expect(v.dumpsOff).toBe(false);
    expect(crashCausesView({ dumps: [], dumpSetting: 0 }, NOW).dumpsOff).toBe(true);
  });

  it("drops what doesn't fit: a strange file name, a time in the future, a device id with a script in it", () => {
    const v = crashCausesView({ dumps: [
      { file: "..\\evil.dmp", at: NOW },
      { file: "a.dmp", at: NOW + 9 * 864e5 },
      { file: "b.dmp", at: NOW, cause: { file: "bad file.sys", by: "stack" } },
      { file: "c.dmp", at: NOW, cause: { file: "x.sys", by: "stack", devices: ["PCI\\OK\\1", "<script>"] } },
    ] }, NOW);
    expect(v.dumps.map((d) => d.file)).toEqual(["b.dmp", "c.dmp"]);
    expect(v.dumps[0].cause).toBeUndefined();
    expect(v.dumps[1].cause!.devices).toEqual(["PCI\\OK\\1"]);
  });

  it("says what a driver is and the facts under it", () => {
    expect(makerWord("Advanced Micro Devices, Inc.")).toBe("AMD");
    expect(makerWord("Realtek Semiconductor Corp.")).toBe("Realtek");
    expect(causeWhat("rtwlane.sys", false, "Realtek Semiconductor Corp.", "Realtek Wireless LAN Driver")).toBe("Realtek's Wi-Fi driver");
    expect(causeWhat("foo.sys", false, "Acme Inc.", "Acme Fan Control")).toBe("Acme's Fan Control");
    expect(causeWhat("bar.sys", true)).toBe("part of Windows");
    const v = crashCausesView(raw, NOW);
    expect(causeLine(v.dumps[0].cause!)).toBe("nvlddmkm.sys, NVIDIA's graphics driver");
    expect(causeFacts(v.dumps[0].cause!, 4)).toEqual(["NVIDIA, version 32.0.15.6590", "In 2 of 4 crash dumps"]);
    expect(causeFacts(v.dumps[2].cause!, 4)).toEqual(["In 1 of 4 crash dumps", "Part of Windows: the real cause is often another driver or memory"]);
  });

  it("finds a blue screen's dump by the file its event names, else the nearest one before it", () => {
    const v = crashCausesView(raw, NOW);
    const named = { t: NOW, message: "The bugcheck was: 0x000000d1 (...). A dump was saved in: C:\\WINDOWS\\Minidump\\121926-2-01.dmp. Report Id: x." };
    expect(eventDumpFile(named)).toBe("121926-2-01.dmp");
    expect(dumpForEvent(named, v)?.file).toBe("121926-2-01.dmp");
    expect(dumpForEvent({ t: NOW - 2 * H + 90_000, message: "The computer has rebooted from a bugcheck." }, v)?.file).toBe("122126-1-01.dmp");
    expect(dumpForEvent({ t: NOW - 30 * H, message: "" }, v)).toBeUndefined();
  });

  it("matches each of Atlas's demo blue screens to a dump that points at NVIDIA's driver", async () => {
    DemoClient.pace = 0;
    const view = await new DemoClient().crashCauses!("demo-atlas");
    const now = Date.now();
    const screens = cleanEvents(demoEvents("tower", now)).filter((e) => e.id === 1001);
    expect(screens).toHaveLength(2);
    for (const e of screens) expect(dumpForEvent(e, view)?.cause?.file).toBe("nvlddmkm.sys");
    expect(view.top?.count).toBe(2);
    expect((await new DemoClient().crashCauses!("demo-pebble")).dumps).toEqual([]);
    DemoClient.pace = 1;
  });
});
