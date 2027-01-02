// The sheets of screens, batteries, network adapters, sound devices, power supplies and fans: what someone sees on them.
import { describe, expect, it } from "vitest";
import { screenNow, sheetOf, withoutPrivate, type UnitFacts } from "../src";
import { displayUnits } from "../src/demo/units/display";
import { networkUnits } from "../src/demo/units/network";
import { gamingScreen, tv } from "./fixtures/units/display";
import { dellBattery, jasonFans, jasonNetwork, jasonPsu, jasonSound, silentBattery } from "./fixtures/units/other";

/** The sheet as [label, what it says] by the field's id. */
const seen = (u: UnitFacts) => Object.fromEntries(sheetOf(u).groups.flatMap((g) => g.rows).map((r) => [r.id.replace(/^\w+\./, ""), r.text ?? `(${r.say})`]));
const first = (u: UnitFacts) => sheetOf(u).groups[0].rows.map((r) => [r.label, r.text ?? `(${r.say})`]);

describe("a screen's sheet", () => {
  it("opens on how it runs against what it can do", () => {
    expect(first(gamingScreen)).toEqual([
      ["Resolution", "2560 × 1440"], ["Made for", "2560 × 1440"], ["Refresh rate", "165 Hz"], ["Fastest it can go", "165 Hz"], ["Color depth", "10-bit"], ["Color format", "RGB"], ["HDR", "Off"], ["Variable refresh in use", "On"], ["Size of text and apps", "100%"],
    ]);
  });
  it("works out its sharpness, shape and colors, as CIE 1931 areas", () => {
    expect(seen(gamingScreen)).toMatchObject({ size: "27.2 inches", ppi: "108 per inch", aspect: "16:9", adaptive: "Yes, 60 to 165 Hz", lfc: "Yes: it can show each frame twice", nits: "409 nits", kind: "(No screen tells a PC this. Its maker's page does)", white: "6,500 K" });
    const s = seen(gamingScreen);
    expect([s.srgb, s.p3, s.adobe, s.bt2020]).toEqual(["100%", "95%", "87%", "70%"]);
  });
  it("says whether the cable has room for its fastest rate", () => {
    // HBR3 over four lanes: 32.4 Gb/s less a fifth. 2560 x 1440 at 164.96 Hz takes 699.5 MHz of 30-bit pixels.
    expect(seen(gamingScreen)).toMatchObject({ carries: "25.9 Gb/s", needs: "21 Gb/s", needsMax: "21 Gb/s", link: "HBR3, 4 lanes (32.4 Gb/s)" });
    expect(seen(tv)).toMatchObject({ connector: "HDMI", link: "(HDMI doesn't tell a PC how fast the cable runs)", linkMax: "48 Gb/s over 4 lanes (HDMI 2.1)", carries: "42.7 Gb/s", needs: "35.6 Gb/s", hdmiVrr: "48 to 120 Hz", white2: "200 nits", size: "(This screen doesn't say. TVs often don't)", ppi: "(Needs the screen's size, which it doesn't say)" });
  });
  it("keeps the serial number and the long lists on the PC, but not what's worked out from them", () => {
    const [sent] = withoutPrivate([gamingScreen]);
    const s = seen(sent);
    expect([s.serial, s.raw, s.modes, s.timings]).toEqual(Array(4).fill("(Shown in Rig on the PC itself)"));
    expect(s.needsMax).toBe("21 Gb/s");
    expect(JSON.stringify(sent)).not.toContain("RIGDEMO");
  });
  it("follows the screen when its rate changes, without the old rate's figures", () => {
    const lg = displayUnits("atlas")[0];
    expect(seen(lg)).toMatchObject({ refresh: "60 Hz", exact: "59.95 Hz", needs: "5.8 Gb/s" });
    const after = seen(screenNow(lg, { width: 2560, height: 1440, refreshHz: 165, maxRefreshHz: 165 }));
    expect(after).toMatchObject({ refresh: "165 Hz", exact: "164.96 Hz", needs: "16.8 Gb/s", total: "(It changed. Rig reads it again soon)" });
    expect(screenNow(lg, { width: 2560, height: 1440, refreshHz: 60 })).toBe(lg);
  });
});

describe("a battery's sheet", () => {
  it("says what it holds of what it held new", () => {
    expect(first(dellBattery)).toEqual([["Holds when full", "49.2 Wh"], ["Held when new", "57.0 Wh"], ["Of what it held new", "86.3%"], ["Wear", "13.7%"], ["Charge cycles", "212"]]);
    expect(seen(dellBattery)).toMatchObject({ name: "DELL 0VG93N7", maker: "Simplo (SMP)", chemistry: "Lithium polymer", voltage: "11.4 V", made: "May 2, 2023", history: "2 rows" });
  });
  it("says why, for one that keeps quiet", () => {
    expect(seen(silentBattery)).toMatchObject({ full: "41.0 Wh", holds: "(Needs what it held new, which this battery doesn't say)", cycles: "(This laptop doesn't count them for Windows)" });
  });
});

describe("the other parts' sheets", () => {
  it("a wired adapter has no Wi-Fi rows, and a Wi-Fi one has them all", () => {
    expect(sheetOf(jasonNetwork).groups.map((g) => g.id)).not.toContain("wifi");
    expect(seen(jasonNetwork)).toMatchObject({ chip: "Intel Ethernet Connection (2) I219-V, revision 00", speed: "1 Gb/s", speedMax: "1 Gb/s", id: "8086:15B8, made for 1462:7B48", standard: "(It isn't Wi-Fi)", received: "18.4 GB" });
    const [comet] = networkUnits("comet");
    expect(seen(comet)).toMatchObject({ band: "6 GHz", channel: "37", width: "160 MHz", security: "WPA3 Personal, AES", radio: "Wi-Fi 6E (802.11ax)" });
  });
  it("no network name or address leaves the PC", () => {
    const s = JSON.stringify(withoutPrivate([jasonNetwork, ...networkUnits("comet"), ...networkUnits("atlas")]));
    for (const secret of ["192.168.", "Comet's home", "30:9C:23", "50:2E:91", "02:00:00", "fe80"]) expect(s).not.toContain(secret);
  });
  it("sound names its chip, a supply without a cable says so, and the fans their controller", () => {
    expect(seen(jasonSound)).toMatchObject({ codec: "Realtek ALC892", rate: "48 kHz", bits: "24-bit", exclusive: "Yes", jackColor: "Green" });
    expect(first(jasonPsu)).toEqual([["Model", "(Windows can't see a power supply without a USB cable to the board. Its label has the model)"], ["Talks to this PC", "No, as most don't"], ["It reports", "(Windows can't see a power supply without a USB cable to the board. Its label has the model)"]]);
    expect(seen(jasonFans)).toMatchObject({ chip: "Nuvoton NCT6797D", headers: "4" });
  });
});
