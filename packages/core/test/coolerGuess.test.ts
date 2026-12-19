// Rig's guess at a desktop's cooler, liquid or air, from what it already reads: the 3D view draws it until the person
// picks one under Customize, and the note over the view says what Rig went on.
import { describe, expect, it } from "vitest";
import { LocalClient, MemoryStore, boardItemFor, buildPC, coolerLine, guessCooler, resolveBuild, typicalParts, typicalPartsLine, type HelperLink, type HistoryPoint, type Sensor, type Snapshot } from "../src";
import { SimulatedLink, fixtures } from "../src/demo";

const fan = (name: string, value: number | null, hw: Sensor["hw"] = "board"): Sensor => ({ id: `/${hw}/fan/${name}`, hw, hwName: "MAG B650 TOMAHAWK WIFI", type: "fan", name, value });
const temp = (name: string, value: number | null): Sensor => ({ id: `/board/temperature/${name}`, hw: "board", hwName: "ROG STRIX X670E-E", type: "temperature", name, value });
const pcWith = (sensors: Sensor[], picks?: { cooler?: string }) => {
  const snap: Snapshot = { at: 0, elevated: true, sensors };
  return buildPC(structuredClone(fixtures.atlas.inv), snap, null, picks ? { picks } : {});
};

describe("guessing the cooler from what Rig reads", () => {
  it("calls it liquid when something turns on the board's pump header, and says so", () => {
    for (const name of ["AIO Pump", "Pump Fan", "W_PUMP+", "Water Pump", "PUMP_FAN1"]) {
      expect(guessCooler({ sensors: [fan("CPU Fan", 1100), fan(name, 2700)] }), name).toEqual({ liquid: true, pump: name, because: `something is plugged into the board's pump header (${name})` });
    }
    // Each maker's own name for the header: MSI's PUMP_SYS1, Gigabyte's SYS_FAN5_PUMP and "System Fan #5 / Pump".
    for (const name of ["PUMP_SYS1", "SYS_FAN5_PUMP", "System Fan #5 / Pump"]) expect(guessCooler({ sensors: [fan(name, 2700)] }), name).toMatchObject({ liquid: true, pump: name });
    // ASRock's CHA_FAN1/WP is a case fan header that can also run a pump, and a pumpkin is no pump.
    for (const name of ["CHA_FAN1/WP", "Pumpkin"]) expect(guessCooler({ sensors: [fan(name, 1200)] }), name).toBeUndefined();
  });

  it("keeps air when the pump header reads 0 or isn't there", () => {
    expect(guessCooler({ sensors: [fan("CPU Fan", 1100), fan("AIO Pump", 0)] })).toBeUndefined();
    expect(guessCooler({ sensors: [fan("CPU Fan", 1100), fan("Pump Fan", null)] })).toBeUndefined();
    // A few rpm is noise on an empty input, not a pump.
    expect(guessCooler({ sensors: [fan("Pump Fan", 40)] })).toBeUndefined();
    // A plain numbered input says nothing of what's on it.
    expect(guessCooler({ sensors: [fan("Fan #2", 2700)] })).toBeUndefined();
    expect(guessCooler({})).toBeUndefined();
  });

  it("calls it liquid for a liquid cooler's USB controller, by name or by a maker that only makes those", () => {
    expect(guessCooler({ devices: [{ name: "Logitech USB Receiver", id: "USB\\VID_046D&PID_C52B\\5&1" }, { name: "NZXT Kraken Elite 360", id: "USB\\VID_1E71&PID_300C\\6&2" }] }))
      .toEqual({ name: "NZXT Kraken Elite 360", liquid: true, because: "NZXT Kraken Elite 360 is plugged in by USB" });
    expect(guessCooler({ devices: [{ name: "iCUE COMMANDER CORE", id: "USB\\VID_1B1C&PID_0C1C\\1" }] })).toMatchObject({ liquid: true });
    expect(guessCooler({ devices: [{ name: "USB Input Device", id: "HID\\VID_2433&PID_B200\\7&3" }] })).toMatchObject({ liquid: true, because: "a liquid cooler's controller is plugged in by USB (USB Input Device)" });
    // Corsair's fan hubs and NZXT's keyboards share those makers' ids, so they say nothing.
    expect(guessCooler({ devices: [{ name: "iCUE COMMANDER CORE XT", id: "USB\\VID_1B1C&PID_0C2A\\1" }, { name: "Corsair K70 RGB", id: "USB\\VID_1B1C&PID_1B49\\1" }, { name: "NZXT Function", id: "USB\\VID_1E71&PID_2103\\1" }] })).toBeUndefined();
  });

  it("calls it liquid when the board reads a water temperature, and not for an empty sensor input", () => {
    expect(guessCooler({ sensors: [temp("Water In", 31)] })).toEqual({ liquid: true, because: "the board reads a water sensor (Water In)" });
    expect(guessCooler({ sensors: [temp("Water In", null), temp("Water Out", -40)] })).toBeUndefined();
    expect(guessCooler({ sensors: [temp("W_OUT", 33)] })).toEqual({ liquid: true, because: "the board reads a water sensor (W_OUT)" });
    // A plain thermistor header takes any probe, or reads the board itself with none.
    expect(guessCooler({ sensors: [temp("T_Sensor", 31), temp("EC_TEMP1", 30)] })).toBeUndefined();
  });

  it("calls it liquid when software that only runs liquid coolers starts with Windows, and not for makers' apps that run fans and lights too", () => {
    const app = (name: string, command = `"C:\\Program Files\\${name}\\${name}.exe"`) => ({ name, command });
    expect(guessCooler({ apps: [app("Steam"), app("RGB Software", "C:\\Program Files\\Asetek\\RGB.exe")] })).toEqual({ liquid: true, because: "Asetek's cooler software, which only runs liquid coolers, starts with Windows" });
    expect(guessCooler({ apps: [app("EK-Connect")] })).toMatchObject({ liquid: true });
    expect(guessCooler({ apps: ["NZXT CAM", "iCUE", "L-Connect 3", "ArmouryCrate", "MSI Center", "DeepCool", "aquasuite"].map((n) => app(n)) })).toBeUndefined();
  });

  it("goes by a liquid cooler's own controller first, and by a model the person named", () => {
    const kraken: Sensor = { id: "/nzxt/0/fan/0", hw: "cooler", hwName: "NZXT Kraken X63", type: "fan", name: "Pump", value: 2400 };
    expect(guessCooler({ sensors: [kraken, fan("Pump Fan", 0)] })).toEqual({ name: "NZXT Kraken X63", liquid: true, because: "it reports itself as NZXT Kraken X63" });
    expect(guessCooler({ names: ["Noctua NH-D15"], sensors: [fan("AIO Pump", 2700)] })).toEqual({ name: "Noctua NH-D15", because: "you named it Noctua NH-D15" });
  });
});

// The owner's tower: an MSI Z370-A PRO whose board names its inputs by number only, with the liquid cooler's pump on
// input 1 at a steady 2,200 to 2,300 rpm whatever its 13% setting, and no cooler controller on USB.
const lpc = "/lpc/nct6795d/0";
const input = (n: number, rpm: number, min: number | null, max: number | null, name = `Fan #${n}`): Sensor => ({ id: `${lpc}/fan/${n - 1}`, hw: "board", hwName: "Nuvoton NCT6795D", type: "fan", name, value: rpm, min, max });
const duty = (n: number, pct: number, min: number | null = null, name = `Fan #${n}`): Sensor => ({ id: `${lpc}/control/${n - 1}`, hw: "board", hwName: "Nuvoton NCT6795D", type: "control", name, value: pct, min, max: null });
const owner = (): Sensor[] => [input(1, 2284, 0, 2308), input(2, 640, 0, 1100), duty(1, 13), duty(2, 30)];
/** A day of readings where the board's fastest fan held near `rpm` while the processor went from 40 to 70°C. */
const heldDay = (rpm: number): HistoryPoint[] => [40, 45, 50, 55, 60, 65, 70].flatMap((cpu, i) => [0, 1, 2].map((k) => ({ t: i * 3 + k, cpu: cpu + k, gpu: null, busy: false, fan: rpm + k * 10, boardFan: rpm + k * 10 })));

describe("a fan input that runs like a pump", () => {
  it("calls it liquid when an input runs fast and steady while set low, and names the input", () => {
    expect(guessCooler({ sensors: owner() })).toEqual({ liquid: true, pump: "Fan #1", because: "a fan input runs fast and steady like a pump (Fan #1)" });
  });

  it("keeps the guess when the board turns the duty up under load and the speed stays put", () => {
    // Set to 70% now, 13% at its lowest since the helper started, and never off 2,200 to 2,308 rpm.
    expect(guessCooler({ sensors: [input(1, 2290, 2210, 2308), duty(1, 70, 13)] })).toMatchObject({ liquid: true, pump: "Fan #1" });
    // With no steady low reading of its own, a day of history where it held that speed vouches for it instead.
    expect(guessCooler({ sensors: [input(1, 2290, 0, 2308), duty(1, 70, 13)] })).toBeUndefined();
    expect(guessCooler({ sensors: [input(1, 2290, 0, 2308), duty(1, 70, 13)], history: heldDay(2280) })).toMatchObject({ liquid: true, pump: "Fan #1" });
  });

  it("keeps air for a fan that follows its control, or one set high", () => {
    // A processor fan at full speed, named or not.
    expect(guessCooler({ sensors: [input(1, 2400, 2350, 2450, "CPU Fan"), duty(1, 100, 100, "CPU Fan")] })).toBeUndefined();
    expect(guessCooler({ sensors: [input(1, 2400, 2350, 2450), duty(1, 100, 100)] })).toBeUndefined();
    // The CPU input fast while set low holds the cooler's fan on full power as often as a pump.
    expect(guessCooler({ sensors: [input(1, 2300, 2250, 2320, "CPU Fan"), duty(1, 20, 20, "CPU Fan")] })).toBeUndefined();
    expect(guessCooler({ sensors: [input(1, 2300, 2250, 2320, "CPU_FAN1"), duty(1, 20, 20, "CPU_FAN1")] })).toBeUndefined();
    // Set low now, but it ran at 3,000 earlier: it follows its control.
    expect(guessCooler({ sensors: [input(1, 2100, 900, 3000), duty(1, 30, 20)] })).toBeUndefined();
    // A three-pin case fan on full power whatever the setting: steady, but no faster than such fans run.
    expect(guessCooler({ sensors: [input(1, 1600, 1580, 1620), duty(1, 20, 20)] })).toBeUndefined();
    // No duty to go on: a fast steady fan could be at full speed by choice.
    expect(guessCooler({ sensors: [input(1, 2300, 2250, 2320)] })).toBeUndefined();
    // A fan that stops at rest and spins up when set high, whose control read 0 at start.
    expect(guessCooler({ sensors: [input(1, 2200, 0, 2600), duty(1, 60, 0)] })).toBeUndefined();
    // Set high now; a control's 0 since start is no low duty.
    expect(guessCooler({ sensors: [input(1, 2250, 2200, 2300), duty(1, 100, 0)] })).toBeUndefined();
  });

  it("never reads a laptop's fans as a pump", () => {
    const snap: Snapshot = { at: 0, elevated: true, sensors: [input(1, 4200, 4100, 4300), duty(1, 20, 20)] };
    expect(buildPC(structuredClone(fixtures.pebble.inv), snap, null).cooler).toBeUndefined();
  });

  it("goes by named evidence first: the pump header, and a cooler the person named", () => {
    expect(guessCooler({ sensors: [...owner(), fan("AIO Pump", 2700)] })).toMatchObject({ pump: "AIO Pump" });
    expect(guessCooler({ names: ["Noctua NH-D15"], sensors: owner() })).toEqual({ name: "Noctua NH-D15", because: "you named it Noctua NH-D15" });
  });

  it("matches each maker's pump header name to the board's pump header", () => {
    const board = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board.items;
    for (const n of ["PUMP_SYS1", "AIO_PUMP", "W_PUMP+", "SYS_FAN5_PUMP"]) expect(boardItemFor(n, board)?.id, n).toBe("pump-fan");
  });
});

describe("the 3D view's cooler and its note", () => {
  it("draws the owner's tower with a liquid cooler from its steady fan, and says why", () => {
    const pc = buildPC(structuredClone(fixtures.atlas.inv), { at: 0, elevated: true, sensors: owner() }, null);
    expect(resolveBuild({ cooler: pc.cooler }).cooler).toMatchObject({ kind: "aio", source: "estimated" });
    expect(coolerLine(pc)).toBe("The cooler is drawn as liquid cooled because a fan input runs fast and steady like a pump (Fan #1). Change it under Customize on My PC.");
    expect(typicalParts({ ...pc, picks: { cooler: "air" } })).not.toContain("cooler");
    expect(resolveBuild({ cooler: pc.cooler, picks: { cooler: "air" } }).cooler).toMatchObject({ source: "picked", kind: "dual-tower" });
  });

  it("goes by the apps that start with Windows and the devices Rig last read", () => {
    const facts = { ...structuredClone(fixtures.atlas.facts), startupApps: [{ name: "EK-Connect", command: "EK-Connect.exe", enabled: true, scope: "machine" as const }] };
    expect(buildPC(structuredClone(fixtures.atlas.inv), { at: 0, elevated: true, sensors: [] }, facts).cooler).toMatchObject({ liquid: true });
    const devices = [{ name: "NZXT Kraken Elite 360", id: "USB\\VID_1E71&PID_300C\\6&2" }];
    expect(buildPC(structuredClone(fixtures.atlas.inv), { at: 0, elevated: true, sensors: [] }, null, {}, {}, { devices }).cooler).toMatchObject({ name: "NZXT Kraken Elite 360", liquid: true });
  });

  it("draws a liquid cooler once the Devices tab has read a liquid cooler's USB controller", async () => {
    const sim = new SimulatedLink(fixtures.atlas.inv, fixtures.atlas.facts);
    const quiet = async () => { const s = await sim.snapshot(); return { ...s, sensors: s.sensors.filter((x) => x.hw !== "cooler" && !/pump|water|coolant/i.test(x.name)) }; };
    const link: HelperLink = { hello: () => sim.hello(), inventory: () => sim.inventory(), facts: () => sim.facts(), snapshot: quiet, apply: (c) => sim.apply(c),
      devices: async () => ({ at: 1, devices: [{ kind: "usb", name: "NZXT Kraken Elite 360", id: "USB\\VID_1E71&PID_300C\\6&2" }] }) };
    const local = new LocalClient(link, new MemoryStore(), null, { tickMs: 1e9, syncEveryMs: 1e9 });
    const [before] = await local.machines();
    expect(before.cooler?.liquid).toBeFalsy();
    await local.devices!(before.id);
    const [after] = await local.machines();
    expect(after.cooler).toMatchObject({ liquid: true, because: "NZXT Kraken Elite 360 is plugged in by USB" });
  });

  it("draws a liquid cooler by default when the pump header turns, and says why", () => {
    const pc = pcWith([fan("CPU Fan", 1100), fan("AIO Pump", 2700)]);
    expect(resolveBuild({ cooler: pc.cooler }).cooler).toMatchObject({ kind: "aio", source: "estimated" });
    expect(typicalParts(pc)).not.toContain("cooler");
    expect(coolerLine(pc)).toBe("The cooler is drawn as liquid cooled because something is plugged into the board's pump header (AIO Pump). Change it under Customize on My PC.");
  });

  it("keeps the typical air cooler and today's words when nothing says liquid", () => {
    const pc = pcWith([fan("CPU Fan", 1100), fan("AIO Pump", 0)]);
    expect(resolveBuild({ cooler: pc.cooler }).cooler).toMatchObject({ kind: "dual-tower", source: "generic" });
    expect(coolerLine(pc)).toBeNull();
    expect(typicalPartsLine(typicalParts(pc))).toBe("The case, case fans, power supply, cooler and graphics card are typical ones. Rig can't see them.");
  });

  it("draws the person's choice over the guess, either way, with no note on the cooler", () => {
    const liquidGuess = pcWith([fan("AIO Pump", 2700)], { cooler: "air" });
    expect(resolveBuild({ cooler: liquidGuess.cooler, picks: liquidGuess.picks }).cooler).toMatchObject({ kind: "dual-tower", source: "picked" });
    expect(coolerLine(liquidGuess)).toBeNull();
    expect(typicalParts(liquidGuess)).not.toContain("cooler");
    const airGuess = pcWith([], { cooler: "liquid" });
    expect(resolveBuild({ cooler: airGuess.cooler, picks: airGuess.picks }).cooler).toMatchObject({ kind: "aio", radiator: 360, source: "picked" });
  });
});
