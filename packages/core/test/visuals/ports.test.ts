// Which port a screen is in, as far as Windows says: sure on a card's one HDMI port, "maybe" on three DisplayPorts.
import { describe, expect, it } from "vitest";
import { buildVisual, pcBoard, type DisplayLink, type PC, type PortsVisual, type VisualData, type VisualInput } from "../../src";
import { pcData } from "./pc";

const screen = (name: string, connection: DisplayLink["connection"], onCard?: boolean, more: Partial<DisplayLink> = {}): DisplayLink => ({ name, width: 2560, height: 1440, refreshHz: 60, connection, onCard, ...more });
const LG = screen("LG 27GP850", "displayport", true, { maxRefreshHz: 165 }), DELL = screen("Dell P2422H", "hdmi", true);
/** One HDMI and three DisplayPorts. */
const ventus = { picks: { gpu: "msi-ventus2x-4070s-oc" } };
const pc = async (displays: DisplayLink[] | undefined, more: Partial<PC> = ventus): Promise<VisualData> => { const d = await pcData(), view = { ...d.view, displays, ...more }; return { ...d, view, inventory: null, board: () => pcBoard(view) }; };
async function shown(input: VisualInput, d: VisualData) { const b = await buildVisual({ what: "ports", ...input }, d); if ("none" in b) throw new Error(b.none); return { v: b.visual as PortsVisual, says: b.says }; }
const why = async (input: VisualInput, d: VisualData) => { const b = await buildVisual({ what: "ports", ...input }, d); return "none" in b ? b.none : "drew something"; };
const rows = (v: PortsVisual) => v.ports.map((p) => [p.name, p.state, p.holds, !!p.pick]);

describe("the ports a screen is in", () => {
  it("is sure of the one HDMI port, and says maybe for each DisplayPort", async () => {
    const { v, says } = await shown({}, await pc([LG, DELL]));
    expect(rows(v)).toEqual([["DisplayPort 1", "maybe", "LG 27GP850", true], ["DisplayPort 2", "maybe", "LG 27GP850", true], ["DisplayPort 3", "maybe", "LG 27GP850", true], ["HDMI", "used", "Dell P2422H", false]]);
    expect(v.note).toBe("Windows doesn't say which DisplayPort LG 27GP850 is in.");
    expect(says).toContain("DisplayPort 1 (marked): maybe LG 27GP850");
  });

  it("marks the screen the person names", async () => {
    expect((await shown({ place: "dell" }, await pc([LG, DELL]))).v.ports.filter((p) => p.pick).map((p) => p.name)).toEqual(["HDMI"]);
    expect(await why({ place: "samsung" }, await pc([LG, DELL]))).toBe("Rig doesn't see samsung plugged into this PC.");
  });

  it("shows the back of the board when that's where the screen is", async () => {
    const { v, says } = await shown({}, await pc([screen("Dell P2422H", "hdmi", false)]));
    expect(v.title).toBe("Ports on the back of the board");
    expect(rows(v).slice(0, 2)).toEqual([["HDMI", "used", "Dell P2422H", true], ["DisplayPort", "free", undefined, false]]);
    expect(says).toContain("it runs on the processor's graphics");
  });

  it("never calls a port free when Windows didn't say where the screen is", async () => {
    expect((await shown({ of: "back" }, await pc([screen("Dell P2422H", "hdmi")]))).v.ports[0].state).toBe("unknown");
    expect((await shown({}, await pc([screen("Dell P2422H", undefined, true)]))).v.ports.every((p) => p.state === "unknown")).toBe(true);
  });

  it("shows only the port in use on a card whose model it doesn't know", async () => {
    const { v } = await shown({}, await pc([LG], { picks: undefined }));
    expect(rows(v)).toEqual([["DisplayPort", "used", "LG 27GP850", true]]);
    expect(v.note).toMatch(/doesn't know exactly which graphics card this is/);
  });

  it("puts every screen on the board when there's no graphics card", async () => {
    const d = await pc([screen("Dell P2422H", "hdmi")]), none = { ...d, view: { ...d.view, board: { ...d.view.board!, gpu: undefined } } };
    expect((await shown({}, none)).v.ports[0]).toMatchObject({ name: "HDMI", holds: "Dell P2422H", pick: true });
    expect(await why({ of: "graphics" }, none)).toMatch(/no graphics card/);
  });
});

describe("the port for a high refresh rate", () => {
  it("is a free DisplayPort when the fast screen is on HDMI", async () => {
    const { v } = await shown({ of: "fastest" }, await pc([screen("LG 27GP850", "hdmi", true, { maxRefreshHz: 165 })]));
    expect(v.ports.filter((p) => p.pick).map((p) => p.name)).toEqual(["DisplayPort 1"]);
    expect(v.note).toBe("The cable has to carry it too: DisplayPort, or HDMI 2.0 or newer.");
  });
  it("doesn't name a port it can't see on a card it doesn't know", async () => {
    expect(await why({ of: "fastest" }, await pc([DELL], { picks: undefined }))).toMatch(/can't say which ports it has/);
  });
});

describe("a laptop's ports", () => {
  it("shows the one with a screen in it, and says so when none has", async () => {
    const panel = screen("Built-in display", "internal");
    expect(rows((await shown({}, await pc([panel, DELL], { kind: "laptop" }))).v)).toEqual([["HDMI", "used", "Dell P2422H", true]]);
    expect(await why({}, await pc([panel], { kind: "laptop" }))).toMatch(/No other screen is plugged into this laptop/);
  });
});
