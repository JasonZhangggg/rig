// A screen's page as someone sees it: whether it's set up right, what fits its cable, the tests that open at the end, and
// what's left out where Rig can't know it.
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
  await waitFor(() => expect(document.querySelector(".lv-figs")).toBeTruthy(), { timeout: 15_000 });
}
const start = () => fireEvent.click(screen.getByRole("button", { name: "Test this screen" }));
const tests = () => within(screen.getByRole("group", { name: "Which test" })).getAllByRole("button").map((b) => b.textContent);
const show = (name: string) => fireEvent.click(within(screen.getByRole("group", { name: "Which test" })).getByRole("button", { name }));
const face = () => document.querySelector(".mon-face")!.textContent!;
const now = () => [...document.querySelectorAll<HTMLElement>(".lv-figs dl > div")];
const figure = (name: string) => now().find((d) => d.querySelector("dt")!.textContent === name);

describe("a screen's page", { timeout: 20_000 }, () => {
  it("leads with the refresh rate, marked where it could be higher, beside the best it can do", async () => {
    await open();
    expect(now().map((d) => d.querySelector("dt")!.textContent)).toEqual(["Refresh rate", "Resolution", "HDR", "Color", "Variable refresh"]);
    expect(now()[0].textContent).toBe("Refresh rate60 Hzof 165 Hz at most");
    expect(now()[0].querySelector("dd")!.className).toBe("is-look");
    expect(figure("Resolution")!.querySelector("dd")!.className).toBe("");
  });
  it("says which pictures fit the cable, the one it has now marked", async () => {
    await open();
    const cable = screen.getByRole("region", { name: "The cable" }), rows = within(cable).getAllByRole("row");
    expect(cable.textContent).toContain("5.8 of 25.9 Gb/s used");
    expect(rows[0].textContent).toBe("Fits, Gb/s60 Hz, in use now120 Hz144 Hz165 Hz");
    expect(rows[0].querySelector(".now")!.textContent).toBe("60 Hz, in use now");
    expect(cable.querySelector("tr.now")!.textContent).toBe("1440p, 8-bit, in use nowYes 5.8Yes 11.9Yes 14.5Yes 16.8");
    expect(rows.at(-1)!.textContent).toBe("4K, 10-bitYes 16No 32.9No 40No 46.3");
  });
  it("keeps its tests closed until they're asked for, then runs one at a time", async () => {
    await open();
    expect(document.querySelector(".mon-face")).toBeNull();
    start();
    expect(tests()).toEqual(["Motion", "Dead pixels", "Shades", "Black and white"]);
    expect(face()).toMatch(/165 Hz at its best4 px a step60 Hz now12 px a step/);
    show("Dead pixels");
    fireEvent.click(screen.getByRole("button", { name: "Red. Press for the next color" }));
    expect(screen.getByRole("button", { name: "Green. Press for the next color" })).toBeTruthy();
    show("Shades");
    expect(face()).toMatch(/^Top: smooth/);
    show("Black and white");
    expect(face()).toContain("20");
    fireEvent.click(screen.getByRole("button", { name: "Close the test" }));
    expect(document.querySelector(".mon-face")).toBeNull();
  });
  it("says a screen has no variable refresh", async () => {
    await open({ hash: "devices/screen/dell-p2422h" });
    expect(figure("Variable refresh")!.textContent).toBe("Variable refreshNone");
  });
  it("says nothing of variable refresh when it couldn't be read", async () => {
    await open({ facts: { "display.adaptive": { why: "failed", say: "Windows didn't answer" }, "display.vrr": { why: "failed", say: "Windows didn't answer" } } });
    expect(figure("Variable refresh")).toBeUndefined();
  });
  it("has no cable table when nothing says how much it carries", async () => {
    await open({ pc: "pebble" });
    expect(screen.queryByRole("region", { name: "The cable" })).toBeNull();
    expect(document.querySelector(".cable")).toBeNull();
    // The rows still say what's known of the link.
    expect(screen.getByRole("heading", { name: "Link" })).toBeTruthy();
  });
  it("asks for Rig on the screen a test is about", async () => {
    vi.stubGlobal("screen", { width: 1920, height: 1080, availLeft: 2560, availTop: 0 });
    vi.stubGlobal("devicePixelRatio", 1);
    await open();
    start();
    expect(face()).toBe("Move Rig to the LG 27GP850This window is on the Dell P2422H.");
    show("Shades");
    // Moved over, the test is there.
    vi.stubGlobal("screen", { width: 2560, height: 1440, availLeft: 0, availTop: 0 });
    act(() => { window.dispatchEvent(new Event("resize")); });
    expect(face()).toMatch(/^Top: smooth/);
  });
  it("offers no test on the website, where it would be about the screen it's read on", async () => {
    localStorage.setItem("rig.pc", "demo-atlas");
    location.hash = "devices/screen";
    render(<RigApp client={new DemoClient()} host={{ thisPC: () => "another-pc" }} />);
    await waitFor(() => expect(document.querySelector(".lv-figs")).toBeTruthy(), { timeout: 15_000 });
    expect(screen.queryByRole("button", { name: "Test this screen" })).toBeNull();
  });
});
