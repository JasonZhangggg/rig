// The network's, sound's and Windows' own pages: the way out and its check, the way sound takes, and what guards the start.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { FactValue, UnitFacts } from "@rig/core";
import { demoUnits } from "../../core/src/demo/units";
import { StillReading, WithUnits } from "./part-units";
import { moving } from "./moving";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

/** A fresh app each time: the last connection check is kept for as long as the window is open. */
async function open(hash: string, client: DemoClient = new DemoClient(), pc = "demo-atlas") {
  vi.resetModules();
  const { RigApp } = await import("../src/App");
  localStorage.setItem("rig.pc", pc);
  location.hash = hash;
  render(<RigApp client={client} />);
  await waitFor(() => expect(document.querySelector(".ps-card")).toBeTruthy(), { timeout: 15000 });
}
const line = () => document.querySelector(".part-status")?.textContent;
const units = (part: UnitFacts["part"], pc: Parameters<typeof demoUnits>[0] = "atlas") => demoUnits(pc).filter((u) => u.part === part);
/** That part's units with these facts changed. Undefined takes one away. */
const withFacts = (part: UnitFacts["part"], facts: Record<string, FactValue | undefined>) => {
  const first = units(part)[0], said = Object.entries(facts).map(([k, v]) => [k, v ?? { why: "unsupported", say: "Windows doesn't say" }]);
  return new WithUnits([{ ...first, facts: { ...first.facts, ...Object.fromEntries(said) } }]);
};

beforeEach(() => { localStorage.clear(); DemoClient.pace = 0; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Sound, while the first read runs", { timeout: 30000 }, () => {
  it("has a name on every step of the way", async () => {
    await open("devices/sound", new StillReading());
    const steps = within(await screen.findByRole("group", { name: "The way sound takes" })).getAllByRole("button");
    expect(steps.map((b) => b.querySelector("b")!.textContent)).toEqual(["Your apps", "Windows mixes", "Effects", "Sound chip", "Jack"]);
  });
});

describe("The way out", { timeout: 30000 }, () => {
  const way = () => within(screen.getByRole("region", { name: "The way out" }));
  const places = () => way().getAllByRole("button").filter((b) => b.hasAttribute("aria-pressed")).map((b) => b.textContent!);
  const figure = (name: string) => way().getByText(name).closest("div")!.querySelector("dd")!.textContent;

  it("knows nothing past the router until it's asked, then says what came back", async () => {
    await open("devices/network");
    expect(places()[1]).toMatch(/^2\.5Gb\/sCable$/);
    expect(places()[3]).toBe("?");
    expect(places()[4]).toBe("InternetNot checked");
    expect([figure("Names (DNS)"), figure("Lost")]).toEqual(["?", "?"]);
    fireEvent.click(way().getByRole("button", { name: "Check now" }));
    await waitFor(() => expect(places()[3]).toMatch(/^[\d<]+msThere and back$/));
    expect(places()[2]).toMatch(/^Router[<\d]+ ms$/);
    expect(figure("Lost")).toBe("None");
    fireEvent.click(way().getAllByRole("button", { name: /^Internet/ })[0]);
    const outside = within(screen.getByRole("region", { name: "Past the router" })).getByText("Speed").parentElement!;
    // Rig measures no internet speed, and says so.
    expect(outside.textContent).toContain("Not measured");
  });

  it("says in a few words why a check gave nothing, and offers it again", async () => {
    const client = new DemoClient();
    client.checkNetwork = async () => ({ kind: "unsupported", reason: "elsewhere" });
    await open("devices/network", client);
    fireEvent.click(way().getByRole("button", { name: "Check now" }));
    expect(await way().findByText("Runs in the Rig app on Atlas")).toBeTruthy();
    expect(places()[3]).toBe("?");
    client.checkNetwork = async () => { throw new Error("The check took too long. Try again."); };
    fireEvent.click(way().getByRole("button", { name: "Check now" }));
    expect(await way().findByText("The check took too long. Try again.")).toBeTruthy();
  });

  it("asks nothing of an adapter that isn't connected", async () => {
    await open("devices/network", withFacts("network", { "network.state": false, "network.speed": undefined }));
    expect(line()).toContain("Not connected");
    expect(places()[1]).toMatch(/^Not connected/);
    expect(way().queryByRole("button", { name: "Check now" })).toBeNull();
    expect(way().queryByText("Lost")).toBeNull();
  });

  it("says a gigabit adapter held at 100 Mb/s needs a look at its cable", async () => {
    await open("devices/network", withFacts("network", { "network.speed": "100 Mb/s" }));
    expect(line()).toMatch(/^100 Mb\/s, it can do 2\.5 Gb\/s\. Try another cable or port/);
    expect(document.querySelector(".way-link.is-look")).toBeTruthy();
  });

  it("opens each place's facts from the drawing", async () => {
    await open("devices/network");
    fireEvent.click(way().getByRole("button", { name: /^This PC/ }));
    const at = within(document.querySelector<HTMLElement>('[data-place="pc"]')!);
    expect(at.getByRole("heading", { name: "Adapter" }).closest("[inert]")).toBeNull();
  });

  it("moves its dots only while it checks, and none in a hidden window, with motion turned down or once it's gone", async () => {
    const m = moving();
    try {
      let answer = () => {};
      const client = new DemoClient(), real = client.checkNetwork.bind(client);
      client.checkNetwork = async (id) => { await new Promise<void>((r) => { answer = r; }); return real(id); };
      await open("devices/network", client);
      expect(m.held()).toBe(0);
      fireEvent.click(way().getByRole("button", { name: "Check now" }));
      await waitFor(() => expect(m.now()).toHaveLength(2));
      for (const [stop, start] of [[m.hide, m.show], [() => m.seen(false), () => m.seen(true)], [() => m.reduce(true), () => m.reduce(false)]]) {
        await stop(); expect(m.now()).toEqual([]);
        await start(); expect(m.now()).toHaveLength(2);
      }
      await act(async () => answer());
      await waitFor(() => expect(m.held()).toBe(0));
      fireEvent.click(way().getByRole("button", { name: "Check now" }));
      await waitFor(() => expect(m.held()).toBe(2));
      cleanup();
      expect(m.held()).toBe(0);
    } finally { cleanup(); m.done(); }
  });
});

describe("The way sound takes", { timeout: 30000 }, () => {
  const steps = () => within(screen.getByRole("group", { name: "The way sound takes" })).getAllByRole("button").map((b) => b.querySelector("b")!.textContent);
  it("draws every sample of a thousandth of a second at the rate it plays, and at one tried", async () => {
    await open("devices/sound");
    const now = parseFloat(String(units("audio")[0].facts["audio.rate"]));
    const drawn = () => screen.getByRole("img", { name: /^One thousandth of a second/ }).getAttribute("aria-label");
    expect(drawn()).toBe(`One thousandth of a second: ${now} samples`);
    const other = within(screen.getByRole("group", { name: "Try a rate it takes" })).getAllByRole("button").find((b) => b.getAttribute("aria-pressed") === "false")!;
    fireEvent.click(other);
    expect(drawn()).toBe(`One thousandth of a second: ${Math.round(parseFloat(other.textContent!))} samples`);
    // Trying one changes the drawing alone. The figure stays the real one, and no level is made up.
    expect(document.querySelector(".sound-is")!.textContent).toContain(`${now}kHz`);
    expect(document.querySelector("meter, [role=meter]")).toBeNull();
  });
  it("goes from the apps to the jack, and the other way for a microphone", async () => {
    await open("devices/sound");
    const out = steps();
    expect([out[0], out[1], out[2]]).toEqual(["Your apps", "Windows mixes", "Effects"]);
    cleanup();
    const mic = demoUnits("atlas").concat(demoUnits("pebble"), demoUnits("comet"), demoUnits("forge")).find((u) => u.part === "audio" && u.kind === "input")!;
    await open("devices/sound", new WithUnits([mic]));
    expect(steps().at(-1)).toBe("Your apps");
    expect(screen.getByRole("region", { name: "How sound gets in" })).toBeTruthy();
  });
  it("leaves the jack out where Windows names none", async () => {
    await open("devices/sound", withFacts("audio", { "audio.jack": undefined, "audio.jackColor": undefined }));
    expect(steps()).toHaveLength(4);
    expect(document.querySelector(".sound")!.textContent).not.toMatch(/undefined|NaN/);
  });
});

describe("About this Windows", { timeout: 30000 }, () => {
  const guards = () => within(screen.getByRole("list", { name: "From power-on up" })).getAllByRole("listitem");
  const guard = (name: string) => guards().find((g) => g.querySelector("b")!.textContent === name)!;
  it("shows what stands guard in the order it starts, each with its state", async () => {
    await open("windows/about");
    expect(guards()).toHaveLength(6);
    expect(guards()[1].textContent).toMatch(/^Secure BootOn/);
    expect(guard("Memory integrity")).toBeTruthy();
  });
  it("says a guard is off, amber where games ask for it, and what isn't reported as that", async () => {
    await open("windows/about", withFacts("windows", { "windows.secureBoot": "Off", "windows.vbs": undefined, "windows.hvci": undefined, "windows.whea": "None" }));
    expect(guard("Secure Boot").className).toBe("is-look");
    expect(line()).toContain("Secure Boot is off");
    expect(guard("Core isolation (VBS)").textContent).toContain("Not reported");
    expect(guard("Core isolation (VBS)").className).toBe("is-none");
    fireEvent.click(screen.getByRole("button", { name: "Ask what to do" }));
    expect(await screen.findByText(/^Secure Boot is off\. Should I change that on this PC, and how\?/)).toBeTruthy();
  });
  it("puts hardware errors first", async () => {
    await open("windows/about", withFacts("windows", { "windows.secureBoot": "Off", "windows.whea": "3 in 30 days" }));
    expect(line()).toContain("3 hardware errors in 30 days");
  });
});
