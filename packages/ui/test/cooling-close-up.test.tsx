// The fans page: every fan drawn turning at its own speed, the picked one against the heat it answers, and what a person
// does about their fans.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { PC } from "@rig/core";
import { moving } from "./moving";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** The demo with its PCs changed, and a way to change them again. */
function changed(change: (pc: PC) => PC) {
  const client = new DemoClient(), machines = client.machines.bind(client), watch = client.watch.bind(client);
  client.machines = async () => (await machines()).map(change);
  client.watch = (id, cb) => watch(id, (pc) => cb(change(pc)));
  return client;
}
const speeds = (to: (name: string) => number | undefined) => (pc: PC): PC => ({ ...pc, readings: pc.readings?.map((r) => (r.type === "fan" ? { ...r, value: to(r.name) ?? r.value } : r)) });

async function openFans(pc = "demo-atlas", client: DemoClient = new DemoClient()) {
  location.hash = "pc";
  localStorage.setItem("rig.pc", pc);
  render(<RigApp client={client} />);
  fireEvent.click(await screen.findByRole("button", { name: /^Cooling/ }, { timeout: 10000 }));
  return screen.findByRole("region", { name: /^Fans (now|at the last reading)$/ }, { timeout: 10000 });
}
const tiles = () => within(screen.getByRole("group", { name: "Fans" })).getAllByRole("button");
const says = (b: HTMLElement) => b.querySelector(".fan-says")!.textContent!;
const line = () => document.querySelector(".part-status")!.textContent;
const picked = () => tiles().find((b) => b.getAttribute("aria-pressed") === "true")!;

describe("The fans page", { timeout: 20000 }, () => {
  it("shows each fan once with its speed, the board's first and the card's as one after", async () => {
    // The demo tower plays Baldur's Gate 3 on Thursday evenings, and the tests' clock is a Thursday.
    const evening = new Date(); evening.setHours(21, 0, 0, 0);
    vi.setSystemTime(evening);
    await openFans();
    expect(tiles().map(says)).toEqual([...[1, 2, 3, 4].map((n) => expect.stringMatching(new RegExp(`^[\\d,]+rpmFan ${n}$`))), expect.stringMatching(/^[\d,]+rpmCard's fans/)]);
    expect(line()).toMatch(/^(All \d|\d of \d) turning/);
    // The first is picked, with what the board doesn't say of it said as that.
    expect(picked()).toBe(tiles()[0]);
    expect(await screen.findByText("Board doesn't say")).toBeTruthy();
  });

  it("puts no laptop fan on a header, and says nothing of one", async () => {
    await openFans("demo-pebble");
    expect(tiles().length).toBeGreaterThan(0);
    expect(screen.queryByText("Header")).toBeNull();
  });

  it("says what a stopped fan needs only when the others turn and it never stops", async () => {
    await openFans("demo-atlas", changed(speeds((n) => (n === "Fan #2" ? 0 : undefined))));
    await waitFor(() => expect(line()).toContain("Fan 2 stopped"));
    // It opens on the one that needs a look.
    expect(says(picked())).toMatch(/^StoppedFan 2/);
    fireEvent.click(screen.getByRole("button", { name: "Ask what to check" }));
    expect(await screen.findByText(/^Fan 2 has stopped while my other fans turn\./)).toBeTruthy();
  });

  it("says every fan at rest is a cool PC", async () => {
    await openFans("demo-atlas", changed(speeds(() => 0)));
    expect(line()).toBe("All stopped, as when cool");
    expect(document.querySelector(".fan.is-look")).toBeNull();
  });

  // A board fan fast while set low isn't following its control: a pump, or a header that gives it full power.
  it("shows a fan's setting, and says when it ignores it", async () => {
    await openFans("demo-atlas", changed((pc) => { const p = speeds((n) => (n === "Fan #1" ? 2284 : undefined))(pc); return { ...p, readings: [...p.readings!, { id: "fan1-control", part: "fans", name: "Fan #1", type: "control", value: 13 }] }; }));
    expect(says(tiles()[0])).toBe("2,284rpmFan 1set to 13%");
    expect(line()).toContain("Fan 1 ignores its setting");
    expect(screen.getByRole("button", { name: "Ask why" })).toBeTruthy();
  });
});

describe("A fan against the heat it answers", { timeout: 20000 }, () => {
  /** The chart, once the log is read. */
  const plot = async () => { await screen.findByText("Highest seen"); return screen.findByRole("slider", { name: /^Heat to try on/ }); };
  it("turns as it would at another heat while a key or a drag asks, only as far as it was seen, and goes back", async () => {
    await openFans();
    const at = await plot(), was = says(tiles()[0]);
    expect(at.getAttribute("aria-valuetext")).toMatch(/^[\d,]+ rpm now$/);
    const lo = Number(at.getAttribute("aria-valuemin")), hi = Number(at.getAttribute("aria-valuemax"));
    expect(hi - lo).toBeGreaterThan(9);
    for (let i = 0; i < 20; i++) fireEvent.keyDown(at, { key: "PageUp" });
    expect(at.getAttribute("aria-valuetext")).toMatch(new RegExp(`^[\\d,]+ rpm at ${hi}°C$`));
    const hot = parseInt(says(tiles()[0]).replace(",", ""));
    for (let i = 0; i < 30; i++) fireEvent.keyDown(at, { key: "PageDown" });
    expect(at.getAttribute("aria-valuetext")).toMatch(new RegExp(`at ${lo}°C$`));
    expect(hot).toBeGreaterThan(parseInt(says(tiles()[0]).replace(",", "")));
    fireEvent.keyDown(at, { key: "Escape" });
    expect(says(tiles()[0])).toBe(was);
    // The pointer: held along the line, and let go.
    vi.spyOn(at, "getBoundingClientRect").mockReturnValue({ left: 0, width: 600, right: 600, top: 0, bottom: 200, height: 200, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent(at, new MouseEvent("pointerdown", { bubbles: true, clientX: 600 }));
    expect(at.getAttribute("aria-valuetext")).toMatch(new RegExp(`at ${hi}°C$`));
    fireEvent(at, new MouseEvent("pointerup", { bubbles: true, clientX: 600 }));
    expect(says(tiles()[0])).toBe(was);
  });

  it("follows the fan that's picked", async () => {
    await openFans();
    await plot();
    fireEvent.click(tiles()[2]);
    expect((await plot()).getAttribute("aria-label")).toBe("Heat to try on Fan 3");
    expect(screen.getByRole("heading", { level: 2, name: "Fan 3, as the processor warms" })).toBeTruthy();
  });
});

describe("Turning", { timeout: 20000 }, () => {
  let m: ReturnType<typeof moving>;
  beforeEach(() => { m = moving(); });
  afterEach(() => { cleanup(); m.done(); });

  it("turns each fan at a twentieth of its speed, and none off screen, in a hidden window or with motion turned down", async () => {
    await openFans("demo-atlas", changed(speeds(() => 1200)));
    const all = await waitFor(() => { const n = m.now(); expect(n.length).toBeGreaterThan(4); return n; });
    expect(all).toEqual(all.map(() => 1));
    for (const [stop, start] of [[m.hide, m.show], [() => m.seen(false), () => m.seen(true)], [() => m.reduce(true), () => m.reduce(false)]]) {
      await stop(); expect(m.now()).toEqual([]);
      await start(); expect(m.now()).toHaveLength(all.length);
    }
    await act(async () => { location.hash = "pc/ram"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    await waitFor(() => expect(document.querySelector(".fan-row")).toBeNull());
    expect(m.held()).toBe(0);
  });

  it("stands still at the last reading, in words too", async () => {
    await openFans("demo-atlas", changed((pc) => ({ ...speeds(() => 1200)(pc), online: false })));
    expect(screen.getByRole("region", { name: "Fans at the last reading" })).toBeTruthy();
    expect(m.now()).toEqual([]);
  });
});

describe("Looking after them", { timeout: 20000 }, () => {
  it("keeps when the dust was cleaned, and Undo puts it back", async () => {
    const client = new DemoClient(), rename = vi.spyOn(client, "rename");
    await openFans("demo-atlas", client);
    const dust = within(screen.getByRole("region", { name: "Dust" }));
    fireEvent.click(dust.getByRole("button", { name: "I cleaned it today" }));
    expect(rename).toHaveBeenLastCalledWith("demo-atlas", { cleanedAt: expect.stringMatching(/^\d{4}-/) });
    fireEvent.click(await dust.findByRole("button", { name: "Undo" }));
    await dust.findByRole("button", { name: "I cleaned it today" });
  });

  it("opens Slow or loud? from Too loud?", async () => {
    await openFans();
    fireEvent.click(within(screen.getByRole("region", { name: "Too loud?" })).getByRole("button", { name: "Find out why" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("keeps the case in 3D on a tab of its own", async () => {
    await openFans();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(expect.arrayContaining(["Specs", "Sensors", "3D view", "Manual"]));
    expect(screen.queryByRole("region", { name: "3D view" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "3D view" }));
    expect(await screen.findByRole("region", { name: "3D view" })).toBeTruthy();
  });
});
