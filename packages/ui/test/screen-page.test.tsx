// A screen's page as someone sees it: whether it's set up right, the tests on its own face, and what's left out where Rig
// can't know it.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { UnitFacts } from "@rig/core";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");

beforeEach(() => {
  location.hash = ""; localStorage.clear(); window.scrollTo = () => {};
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
  document.documentElement.dataset.motion = "reduce";
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); delete document.documentElement.dataset.motion; });

async function open({ pc = "atlas", hash = "devices/screen", facts = {} as UnitFacts["facts"] } = {}) {
  localStorage.setItem("rig.pc", `demo-${pc}`);
  location.hash = hash;
  const client = new DemoClient(), watch = client.watch.bind(client);
  client.watch = (id, fn) => watch(id, (p) => fn({ ...p, units: p.units?.map((u) => (u.part === "display" ? { ...u, facts: { ...u.facts, ...facts } } : u)) }));
  render(<RigApp client={client} />);
  await waitFor(() => expect(document.querySelector(".glance")).toBeTruthy(), { timeout: 15_000 });
}
const tests = () => within(screen.getByRole("group", { name: "What to show on it" })).getAllByRole("button").map((b) => b.textContent);
const show = (name: string) => fireEvent.click(within(screen.getByRole("group", { name: "What to show on it" })).getByRole("button", { name }));
const face = () => document.querySelector(".mon-face")!.textContent!;
const glance = (name: string) => within(document.querySelector<HTMLElement>(".glance")!).queryByText(name)?.parentElement;

describe("a screen's page", { timeout: 20_000 }, () => {
  it("marks a refresh rate it could beat, beside the best it can do", async () => {
    await open();
    expect(glance("Refresh")!.textContent).toBe("Refresh60 Hz of 165");
    expect(glance("Refresh")!.className).toBe("is-look");
    expect(glance("Resolution")!.className).toBe("");
  });
  it("tries the screen on its own face, one test at a time", async () => {
    await open();
    expect(tests()).toEqual(["Motion", "Frame rate", "Color", "Shades", "Black and white", "Dead pixels"]);
    expect(face()).toMatch(/165 Hz at its best4 px a step60 Hz now12 px a step/);
    show("Color");
    expect(face()).toMatch(/of sRGB/);
    fireEvent.click(screen.getByRole("button", { name: "DCI-P3" }));
    expect(face()).toMatch(/\d+% of DCI-P3.*Films and phones/);
    show("Black and white");
    expect(face()).toContain("20");
  });
  it("moves a game's frame rate from the keyboard and says what the screen does with it", async () => {
    await open();
    show("Frame rate");
    const dot = screen.getByRole("slider", { name: "A game's frame rate" });
    const down = (n: number) => { for (let i = 0; i < n; i++) fireEvent.keyDown(dot, { key: "PageDown" }); };
    down(6);
    expect(face()).toMatch(/In the band\. The screen follows at 105 Hz/);
    down(6);
    expect(face()).toMatch(/Under the band\. Each frame shown 2 times, 90 Hz/);
  });
  it("says a screen with no variable refresh always draws at one rate", async () => {
    await open({ hash: "devices/screen/dell-p2422h" });
    expect(glance("Variable refresh")!.textContent).toBe("Variable refreshNot offered");
    show("Frame rate");
    expect(face()).toBe("No variable refreshAlways 60 Hz. Cap games at 60 to stop tearing.");
  });
  it("says nothing of variable refresh when it couldn't be read", async () => {
    await open({ facts: { "display.adaptive": { why: "failed", say: "Windows didn't answer" }, "display.vrr": { why: "failed", say: "Windows didn't answer" } } });
    expect(glance("Variable refresh")).toBeUndefined();
  });
  it("leaves the colors out when the screen doesn't say its own", async () => {
    await open({ facts: { "display.primaries": { why: "unsupported", say: "This screen doesn't say" } } });
    expect(tests()).not.toContain("Color");
  });
  it("draws no cable when nothing says how much it carries", async () => {
    await open({ pc: "pebble" });
    expect(screen.queryByRole("region", { name: "The cable" })).toBeNull();
    expect(document.querySelector(".cable")).toBeNull();
    // The rows still say what's known of the link.
    expect(screen.getByRole("heading", { name: "Link" })).toBeTruthy();
  });
  it("asks for Rig on the screen a test is about, and still draws what's true anywhere", async () => {
    vi.stubGlobal("screen", { width: 1920, height: 1080, availLeft: 2560, availTop: 0 });
    vi.stubGlobal("devicePixelRatio", 1);
    await open();
    expect(face()).toBe("Move Rig to the LG 27GP850This window is on the Dell P2422H.");
    show("Color");
    expect(face()).toMatch(/of sRGB/);
    // Moved over, the test is there.
    show("Shades");
    vi.stubGlobal("screen", { width: 2560, height: 1440, availLeft: 0, availTop: 0 });
    act(() => { window.dispatchEvent(new Event("resize")); });
    expect(face()).toMatch(/^Top: smooth/);
  });
  it("shows only its drawings on the website, where the tests would be about the screen they're read on", async () => {
    localStorage.setItem("rig.pc", "demo-atlas");
    location.hash = "devices/screen";
    render(<RigApp client={new DemoClient()} host={{ thisPC: () => "another-pc" }} />);
    await waitFor(() => expect(document.querySelector(".glance")).toBeTruthy(), { timeout: 15_000 });
    expect(tests()).toEqual(["Frame rate", "Color"]);
  });
});
