// What someone sees on Storage for each sort of drive: which one it opens on, what's on it to scale, how long it'll last and
// why, and no line where Rig knows too little.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { DrivePace, PC, UnitFacts } from "@rig/core";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");
const { cellsOf, driveNames, linesOf, press } = await import("./storage-sheet");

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
  await screen.findByRole("table", { name: "Drives" }, { timeout: 10_000 });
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
    expect(screen.getByRole("button", { name: /^C: Samsung/, pressed: true }).textContent).toBe("C: 990 PRO");
    const { Free } = cellsOf((await linesOf("Drives"))[0]);
    expect(Free.textContent).toMatch(/^58 GB of/);
    expect(Free.className).toContain("look");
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

describe("a drive's traffic", { timeout: 20_000 }, () => {
  it("is read now, and has no column once the PC's readings stopped", async () => {
    await open();
    const [ssd] = await linesOf("Drives");
    await waitFor(() => expect(cellsOf(ssd)["Read, MB/s"].textContent).toMatch(/^[\d.,]+$/), { timeout: 8000 });
    cleanup();
    await open({ change: (p) => ({ ...p, online: false }) });
    expect(cellsOf((await linesOf("Drives"))[0])["Read, MB/s"]).toBeUndefined();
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
  const life = () => part("How long it'll last"), said = () => [...life().querySelectorAll(".lv-figs dl > div")].map((d) => d.textContent);
  it("gives the years left, the pace it's from and which count runs out first, as figures", async () => {
    await open();
    expect(said()[0]).toMatch(/^Life left(About \d+|Over 100) years\d+% used$/);
    expect(said()[1]).toMatch(/^Written a day[\d.]+ GBover the last 30 days$/);
    expect(said()[2]).toMatch(/^Runs out first(Its own wear count|1,200 TB rating)/);
    expect(life().querySelector("svg")).toBeNull();
  });
  it("gives no years for a drive too new to tell, and says why", async () => {
    await open({ change: ssd({ "ssd.hours": 300, "ssd.life": 100, "ssd.written": 2e11 }) });
    expect(life().textContent).toContain("Too new to say");
    expect(said()).toEqual([]);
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
  await screen.findByRole("table", { name: "Drives" }, { timeout: 10_000 });
  expect(screen.queryByRole("link", { name: /^Test the speed/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Measure again/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Check and tidy/ })).toBeNull();
  expect(screen.getByRole("button", { name: /^What fills it/ })).toBeTruthy();
}, 20_000);
