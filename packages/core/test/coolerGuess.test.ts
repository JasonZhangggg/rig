// Rig's guess at a desktop's cooler, liquid or air, from what it already reads: the 3D view draws it until the person
// picks one under Customize, and the note over the view says what Rig went on.
import { describe, expect, it } from "vitest";
import { buildPC, coolerLine, guessCooler, resolveBuild, typicalParts, typicalPartsLine, type Sensor, type Snapshot } from "../src";
import { fixtures } from "../src/demo";

const fan = (name: string, value: number | null, hw: Sensor["hw"] = "board"): Sensor => ({ id: `/${hw}/fan/${name}`, hw, hwName: "MAG B650 TOMAHAWK WIFI", type: "fan", name, value });
const temp = (name: string, value: number | null): Sensor => ({ id: `/board/temperature/${name}`, hw: "board", hwName: "ROG STRIX X670E-E", type: "temperature", name, value });
const pcWith = (sensors: Sensor[], picks?: { cooler?: string }) => {
  const snap: Snapshot = { at: 0, elevated: true, sensors };
  return buildPC(structuredClone(fixtures.atlas.inv), snap, null, picks ? { picks } : {});
};

describe("guessing the cooler from what Rig reads", () => {
  it("calls it liquid when something turns on the board's pump header, and says so", () => {
    for (const name of ["AIO Pump", "Pump Fan", "W_PUMP+", "Water Pump", "PUMP_FAN1"]) {
      expect(guessCooler({ sensors: [fan("CPU Fan", 1100), fan(name, 2700)] }), name).toEqual({ liquid: true, because: `something is plugged into the board's pump header (${name})` });
    }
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
  });

  it("goes by a liquid cooler's own controller first, and by a model the person named", () => {
    const kraken: Sensor = { id: "/nzxt/0/fan/0", hw: "cooler", hwName: "NZXT Kraken X63", type: "fan", name: "Pump", value: 2400 };
    expect(guessCooler({ sensors: [kraken, fan("Pump Fan", 0)] })).toEqual({ name: "NZXT Kraken X63", liquid: true, because: "it reports itself as NZXT Kraken X63" });
    expect(guessCooler({ names: ["Noctua NH-D15"], sensors: [fan("AIO Pump", 2700)] })).toEqual({ name: "Noctua NH-D15", because: "you named it Noctua NH-D15" });
  });
});

describe("the 3D view's cooler and its note", () => {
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
