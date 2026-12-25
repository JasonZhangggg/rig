// What someone sees on Storage for each sort of drive: which one it opens on, what's on it to scale, how long it'll last and
// why, and no line where Rig knows too little.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { DrivePace, PC, UnitFacts } from "@rig/core";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");
const { moving } = await import("./moving");
const { driveNames, press } = await import("./storage-sheet");

beforeEach(() => {
  location.hash = ""; localStorage.clear(); window.scrollTo = () => {};
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
  document.documentElement.dataset.motion = "reduce";
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); delete document.documentElement.dataset.motion; });

const part = (name: string) => screen.getByRole("region", { name });
async function open({ pc = "atlas", c = {}, change = (p: PC) => p }: { pc?: string; c?: ConstructorParameters<typeof DemoClient>[0]; change?: (pc: PC) => PC } = {}) {
  localStorage.setItem("rig.pc", `demo-${pc}`);
  location.hash = "pc/ssd";
  const client = new DemoClient(c), watch = client.watch.bind(client);
  client.watch = (id, fn) => watch(id, (p) => fn(change(p)));
  render(<RigApp client={client} />);
  await screen.findByRole("list", { name: "Drives" }, { timeout: 10_000 });
}
/** Atlas's own SSD with other facts, and what Rig saw written to it. */
const ssd = (more: UnitFacts["facts"], pace?: Record<string, DrivePace>) => (p: PC): PC => ({ ...p, drivePace: pace, units: p.units?.map((u) => (u.part === "ssd" && u.id === "0" ? { ...u, facts: { ...u.facts, ...more } } : u)) });

describe("the drive Storage opens on", { timeout: 20_000 }, () => {
  it("is the one Windows starts from, when nothing is wrong", async () => {
    await open();
    expect(screen.getByRole("button", { name: /^C: Samsung/, pressed: true })).toBeTruthy();
  });
  it("is a full one, which says so in its place in the row and on top of its own part", async () => {
    await open({ c: { atlasFull: true } });
    expect(screen.getByRole("button", { name: /^C: Samsung/, pressed: true }).textContent).toMatch(/^58 GB free/);
    expect(screen.getByRole("list", { name: "Worth a look" }).textContent).toContain("Nearly full, so it slows down");
  });
});

describe("finding a value of another drive", { timeout: 20_000 }, () => {
  it("turns the page to that drive and lights the value there", async () => {
    await open();
    expect(screen.getByRole("button", { name: /^C: Samsung/, pressed: true })).toBeTruthy();
    fireEvent.change(await screen.findByRole("combobox", { name: /^Find any of/ }), { target: { value: "5425 rpm" } });
    fireEvent.click(screen.getByRole("option", { name: /5425 rpm/ }));
    expect(await screen.findByRole("button", { name: /^D: .*BarraCuda|^D: ST/, pressed: true })).toBeTruthy();
    await waitFor(() => expect(document.querySelector(".is-found")?.textContent).toContain("5425 rpm"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("a PC whose readings stopped", { timeout: 20_000 }, () => {
  it("has nothing running along its drives' lanes", async () => {
    const m = moving();
    try {
      delete document.documentElement.dataset.motion;
      await open();
      await waitFor(() => expect(m.now().length).toBeGreaterThan(0), { timeout: 8000 });
      cleanup();
      await open({ change: (p) => ({ ...p, online: false }) });
      await act(async () => { await new Promise((r) => setTimeout(r, 2500)); });
      expect(m.now()).toEqual([]);
    } finally { m.done(); }
  });
});

describe("what's on a drive", { timeout: 20_000 }, () => {
  it("is one bar to scale, the biggest piece opened under it until another is pressed", async () => {
    await open();
    const bar = within(screen.getByRole("group", { name: /^What's on / }));
    const files = bar.getByRole("button", { name: /^Your files, / }), games = bar.getByRole("button", { name: /^Games, / });
    expect(files.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("list", { name: "Biggest in Your files" })).toBeTruthy();
    expect(parseFloat(files.style.flexGrow)).toBeGreaterThan(parseFloat(games.style.flexGrow));
    fireEvent.click(games);
    expect(screen.getByRole("list", { name: "Biggest in Games" }).textContent).toContain("Baldur's Gate 3");
  });
});

describe("how long it'll last", { timeout: 20_000 }, () => {
  const life = () => part("How long it'll last"), said = () => life().querySelector(".life-said")!.textContent!;
  it("leads with the years left, the pace it's from and which count runs out first", async () => {
    await open();
    expect(said()).toMatch(/^About \d+ years left|^Over 100 years left/);
    expect(said()).toMatch(/Written a day[\d.]+ GBOver the last 30 days/);
    expect(said()).toMatch(/Runs out firstIts (own wear count|1,200 TB rating)/);
  });
  it("tries another pace from the keyboard, and goes back to the drive's own", async () => {
    await open();
    const dot = screen.getByRole("slider", { name: "If you wrote this much a day" }), was = said(), at = () => Number(dot.getAttribute("aria-valuenow"));
    const mine = at();
    for (let i = 0; i < 6; i++) fireEvent.keyDown(dot, { key: "PageUp" });
    expect(at()).toBeGreaterThan(mine * 50);
    expect(said()).toMatch(/If you wrote/);
    expect(parseFloat(/[\d.]+/.exec(said())![0])).toBeLessThan(parseFloat(/[\d.]+/.exec(was)![0]));
    expect(dot.getAttribute("aria-valuetext")).toMatch(/a day, .+ left$/);
    fireEvent.click(screen.getByRole("button", { name: "Back to my pace" }));
    await waitFor(() => expect(said()).toBe(was));
  });
  it("draws no line for a drive too new to tell, nor for one with no pace yet, and says why", async () => {
    await open({ change: ssd({ "ssd.hours": 300, "ssd.life": 100, "ssd.written": 2e11 }) });
    expect(life().textContent).toContain("Too new to say");
    expect(screen.queryByRole("slider")).toBeNull();
  });
  it("says of a hard disk that writing doesn't wear it", async () => {
    await open();
    await press("BarraCuda");
    expect(life().textContent).toContain("Writing doesn't wear a hard disk");
  });
});

it("shows a laptop's one drive the same way", async () => {
  await open({ pc: "comet" });
  expect(await driveNames()).toHaveLength(1);
  expect(part("How long it'll last")).toBeTruthy();
  expect(part("Its life so far")).toBeTruthy();
}, 20_000);

it("offers nothing the website can't do", async () => {
  localStorage.setItem("rig.pc", "demo-atlas");
  location.hash = "pc/ssd";
  const client = new DemoClient();
  Object.assign(client, { startTest: undefined, driveCare: undefined, measureDrives: undefined });
  render(<RigApp client={client} />);
  await screen.findByRole("list", { name: "Drives" }, { timeout: 10_000 });
  expect(screen.queryByRole("link", { name: /^Test the speed/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Measure again/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Check and tidy/ })).toBeNull();
  expect(screen.getByRole("button", { name: /^What fills it/ })).toBeTruthy();
}, 20_000);
