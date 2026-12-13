import { describe, expect, it } from "vitest";
import { rearPanel, resolveBuild } from "../src";

const tomahawk = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board;
const card = "NVIDIA GeForce RTX 4070 SUPER";
const screen = (name: string, connection: "hdmi" | "displayport", onCard: boolean) => ({ name, width: 2560, height: 1440, refreshHz: 144, connection, onCard });

describe("the board's rear panel", () => {
  it("lists the ports MSI's specification gives, fastest USB first", () => {
    const p = rearPanel(tomahawk)!;
    expect(p.ports.map((x) => (x.count ? `${x.name} ×${x.count}` : x.name))).toEqual([
      "HDMI", "DisplayPort", "USB-C 20Gbps", "USB 10Gbps ×3", "USB 5Gbps ×4", "USB 2.0 ×2", "2.5G LAN", "Audio",
    ]);
    expect(p.check).toBeUndefined();
  });

  it("says so when a screen is on the board's video out while a graphics card is in", () => {
    const p = rearPanel(tomahawk, [screen("DELL U2723QE", "hdmi", false), screen("LG 27GP850", "displayport", true)], card)!;
    expect(p.ports.find((x) => x.name === "HDMI")?.screens).toEqual(["DELL U2723QE"]);
    expect(p.ports.find((x) => x.name === "DisplayPort")?.screens).toEqual([]);
    expect(p.check).toEqual({ title: "A screen is on the board", says: "DELL U2723QE is plugged into the board's HDMI port, so it runs on the processor's graphics. Plugged into the graphics card, games run much faster on it." });
  });

  it("says nothing when the board's video out is all there is", () => {
    expect(rearPanel(tomahawk, [screen("DELL U2723QE", "hdmi", false)])?.check).toBeUndefined();
  });

  it("still catches a screen on the board when Rig has no list of the board's ports", () => {
    const typical = resolveBuild({}).board;
    const p = rearPanel(typical, [screen("DELL U2723QE", "hdmi", false)], card)!;
    expect(p.ports).toEqual([]);
    expect(p.check?.title).toBe("A screen is on the board");
  });
});
