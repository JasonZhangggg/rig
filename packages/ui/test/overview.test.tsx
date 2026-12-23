// The home charts on a PC with little or no history: calm words instead of
// broken charts, and gaps instead of zeros.
import { seedClassicHome } from "./classic-home";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fanTrend, insightContext, weekTemps, type HistoryPoint } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import { FansCard } from "../src/pages/overview/FansCard";
import { TempsCard } from "../src/pages/overview/TempsCard";

const sceneCalls = vi.hoisted(() => [] as [string, unknown[]][]);
vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: (_, k) => (...a: unknown[]) => { sceneCalls.push([String(k), a]); } }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

describe("Home charts", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); seedClassicHome(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("says Rig is still learning on a PC with no history yet", async () => {
    const client = new DemoClient();
    client.history = async () => [];
    render(<RigApp client={client} />);
    expect(await screen.findAllByText(/Rig is still learning this week/)).toHaveLength(2);
    expect(screen.getByText(/still learning how fast the fans run/)).toBeTruthy();
    expect(screen.queryByRole("img", { name: /°C/ })).toBeNull();
    expect(screen.queryByText("Hottest")).toBeNull();
    expect(screen.queryByText("Played")).toBeNull();
    expect(document.body.textContent).not.toMatch(/NaN/);
  });

  it("leads each chart of the week with its headline number", async () => {
    render(<RigApp client={new DemoClient()} />);
    const temps = within((await screen.findByRole("heading", { name: "Temperatures this week" })).closest("section")!);
    expect((await temps.findByText("Hottest")).parentElement!.textContent).toMatch(/^\d+°Hottest$/);
    const evenings = within(screen.getByRole("heading", { name: "When you played" }).closest("section")!);
    expect((await evenings.findByText("Played")).parentElement!.textContent).toMatch(/^[\d.,]+ hPlayed$/);
  });

  it("leaves days without readings empty rather than at zero", () => {
    const now = Date.now();
    const points: HistoryPoint[] = [{ t: now - 60_000, cpu: 44, gpu: null, busy: false }];
    const ctx = insightContext({ kind: "tower" }, now);
    render(<TempsCard temps={weekTemps(points, ctx)} name="Atlas" />);
    const chart = screen.getByRole("img");
    expect(chart.getAttribute("aria-label")!.match(/no readings/g)).toHaveLength(6);
    expect(chart.textContent).not.toMatch(/\b0\b|NaN/);
  });

  it("sets each day's temperatures as figures beside the chart", () => {
    const now = Date.now();
    const points: HistoryPoint[] = [
      { t: now - 120_000, cpu: 44, gpu: 40, busy: false },
      { t: now - 60_000, cpu: 61, gpu: 72, busy: true },
    ];
    render(<TempsCard temps={weekTemps(points, insightContext({ kind: "tower" }, now))} name="Atlas" style="rows" />);
    const chart = screen.getByRole("img");
    // From the graphics card's own idle to its peak: not the processor's idle at one end and the card's peak at the other.
    expect(chart.lastElementChild!.textContent).toMatch(/40°72°$/);
  });

  it("names the game on each day it was played", async () => {
    render(<RigApp client={new DemoClient()} />);
    const evenings = within((await screen.findByRole("heading", { name: "When you played" })).closest("section")!);
    expect((await evenings.findAllByText(/Baldur's Gate 3/)).length).toBeGreaterThan(0);
  });

  it("draws the week with character and in words: temperature pills with each row named, a dot grid under day names for the fans, and each day's sittings on its clock with the game's name written out", async () => {
    render(<RigApp client={new DemoClient()} />);
    const temps = (await screen.findByRole("heading", { name: "Temperatures this week" })).closest("section")!;
    await waitFor(() => expect(temps.querySelectorAll(".pl-cap").length).toBeGreaterThan(6));
    // Each row of pills is named once, where it sits, so there is no key to look up.
    for (const name of ["Peak", "Gaming", "Idle"]) expect(within(temps).getByText(name)).toBeTruthy();
    // One part from end to end, its own idle included, with its limit to judge the red day by.
    expect(within(temps).getByText(/^Graphics card, each day, °C, limit 90°$/)).toBeTruthy();
    const fans = screen.getByRole("heading", { name: "Fans" }).closest("section")!;
    await waitFor(() => expect(fans.querySelectorAll("circle.pl-dot").length).toBeGreaterThan(0));
    expect(within(fans).getByText(/^Fastest fan every six hours, last 4 days$/)).toBeTruthy();
    expect(within(fans).getByText(/, fastest now$/)).toBeTruthy();
    expect(within(fans).getByText(/^[\d,]+ rpm$/)).toBeTruthy();
    // The columns say when they are, so nobody counts six-hour steps: day names where each day starts, and Now at the end.
    const axis = fans.querySelector(".pl-axis")!;
    expect(axis.lastElementChild!.textContent).toBe("Now");
    expect(axis.children.length).toBeGreaterThanOrEqual(3);
    const evenings = screen.getByRole("heading", { name: "When you played" }).closest("section")!;
    await waitFor(() => expect(evenings.querySelectorAll(".ev-s").length).toBeGreaterThan(0));
    // A screen reader hears each sitting in words: what ran, whether it ran hot, when, and for how long. Each block
    // names its game in full, its clock and its hours.
    const heard = [...evenings.querySelectorAll(".ev-s > .sr-only")].map((p) => p.textContent!.replace(/\s/g, " "));
    expect(heard.some((t) => /^Baldur's Gate 3, [\d:]+ (PM )?to [\d:]+ [AP]M, [\d.,]+ h$/.test(t))).toBe(true);
    expect(heard.some((t) => /^Cyberpunk 2077, ran hot, [\d:]+ (PM )?to [\d:]+ [AP]M, [\d.,]+ h$/.test(t))).toBe(true);
    const said = [...evenings.querySelectorAll(".ev-in")].map((p) => p.textContent!);
    const clock = "[\\d:]+(\\s[AP]M)? to [\\d:]+\\s[AP]M";
    expect(said.some((t) => new RegExp(`^Baldur's Gate 3${clock}[\\d.,]+ h$`).test(t))).toBe(true);
    expect(said.some((t) => new RegExp(`^Cyberpunk 2077${clock}[\\d.,]+ hran hot$`).test(t))).toBe(true);
    // Names in full, and no unexplained marks.
    for (const t of said) expect(t).not.toMatch(/\b(BG|CS)\b/);
    for (const el of [temps, fans, evenings]) expect(within(el).queryByText(/^(Quiet|Busier|Near the top)$/)).toBeNull();
  });

  it("hides the fan speeds on a PC that reports none", () => {
    const ctx = insightContext({ kind: "laptop" });
    const { container } = render(<FansCard fans={[]} trend={fanTrend([], ctx)} />);
    expect(screen.getByText(/doesn't report fan speeds/)).toBeTruthy();
    expect(container.textContent).not.toMatch(/\d/);
  });

  // Rig started recording an hour ago: the chart says it covers today, not four days.
  it("names the stretch the fan chart covers by the readings it has", () => {
    const now = new Date().setHours(12, 0, 0, 0);
    const ctx = insightContext({ kind: "tower" }, now);
    const hour: HistoryPoint[] = Array.from({ length: 6 }, (_, i) => ({ t: now - (6 - i) * 10 * 60_000, cpu: 45, gpu: 40, busy: false, fan: 2280, boardFan: 2280 }));
    const { container } = render(<FansCard fans={[{ label: "Fan 1", rpm: 2284, max: 2308 }]} trend={fanTrend(hour, ctx)} />);
    expect(within(container).getByText("Fastest fan every six hours, today")).toBeTruthy();
    expect(within(container).getByRole("img", { name: /^Fastest fan every six hours today, up to 2,280 rpm\.$/ })).toBeTruthy();
    expect(container.textContent).not.toMatch(/last 4 days/);
  });

  it("shows the fastest fan on a dial in a small card, against the fastest Rig has seen it spin", () => {
    const fans = [{ label: "Fan 1", rpm: 600, max: 700 }, { label: "Fan 2", rpm: 900, max: 1200 }];
    const { container } = render(<FansCard fans={fans as never} trend={null} compact />);
    expect(screen.getByText("900")).toBeTruthy();
    // Windows doesn't give a fan's rated top speed, so it isn't claimed: the share is of the fastest seen.
    expect(screen.getByText(/^Fan 2, fastest now/).textContent).toMatch(/, 75% of the fastest Rig has seen$/);
    expect(container.textContent).not.toMatch(/top speed/i);
    expect(screen.queryByText(/Fan 1/)).toBeNull();
  });
});

describe("Home hero in 3D", () => {
  // A Home saved with the PC in 3D keeps it: new Homes start part by part (part-by-part.test.tsx).
  beforeEach(() => {
    location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; sceneCalls.length = 0;
    localStorage.setItem("rig.dashboard.v1:demo", JSON.stringify({ v: 2, widgets: [{ id: "pc", kind: "pc", style: "showcase" }], spacing: "normal" }));
  });
  afterEach(() => cleanup());
  const last = (method: string) => sceneCalls.filter(([k]) => k === method).at(-1)?.[1][0];

  it("names each main part's model once and shows its temperature beside it, opening in My PC", async () => {
    render(<RigApp client={new DemoClient()} />);
    const hero = (await screen.findByRole("link", { name: "Open 3D view" })).closest("section")!;
    const reads = within(within(hero).getByRole("group", { name: "Parts and their temperatures now" })).getAllByRole("button");
    // Each block is what the part is, its temperature now and its short name. Memory has no temperature, so only its name.
    expect(reads.map((b) => b.querySelector(".f-block-type")!.textContent)).toEqual(["Processor", "Graphics card", "Memory", "Motherboard"]);
    expect(reads.filter((b) => /^\d+°$/.test(b.querySelector(".f-block-temp")?.textContent ?? "")).length).toBe(3);
    expect(within(hero).getAllByText(/Ryzen 7 7800X3D/)).toHaveLength(1);
    expect(within(hero).getAllByText(/RTX 4070 Super/)).toHaveLength(1);
    fireEvent.click(reads[0]);
    expect(await screen.findByRole("heading", { level: 1, name: /Ryzen 7 7800X3D/ })).toBeTruthy();
  });

  it("says what the count beside the heading counts, and opens what needs a look from the greeting", async () => {
    render(<RigApp client={new DemoClient()} />);
    const todo = within((await screen.findByText("Things to look at")).closest("section")!);
    // Two rows need a look and the rest are only worth knowing: the count says both, so it matches the rows under it.
    expect(todo.getByText("2 need a look")).toBeTruthy();
    expect(todo.getByText("3 worth knowing")).toBeTruthy();
    // What to do opens over Home, and its question is answered beside Home, which stays.
    fireEvent.click(todo.getAllByRole("button").find((b) => b.classList.contains("f-todo-row"))!);
    fireEvent.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Ask Rig about it" }));
    await screen.findByRole("complementary", { name: "Ask" });
    expect(screen.getByText("Things to look at")).toBeTruthy();
  });

  it("turns heat and the exploded view on in the hero, and puts the scene back on leaving", async () => {
    render(<RigApp client={new DemoClient()} />);
    const heat = await screen.findByRole("button", { name: "Heat" });
    const exploded = screen.getByRole("button", { name: "Exploded" });
    expect(heat.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(heat);
    fireEvent.click(exploded);
    expect(heat.getAttribute("aria-pressed")).toBe("true");
    expect(exploded.getAttribute("aria-pressed")).toBe("true");
    expect(last("setHeat")).toBe(true);
    expect(last("setExploded")).toBe(true);
    // Exploded, the parts spread past the case: the PC steps back so the power supply stays off the parts list.
    const tile = screen.getByRole("region", { name: "Atlas in 3D" });
    expect(tile.classList.contains("is-exploded")).toBe(true);
    const hero = readFileSync(join(__dirname, "../src/styles/pages/home-hero.css"), "utf8");
    const left = (sel: RegExp) => Number(hero.match(new RegExp(`${sel.source}[^{]*\\{[^}]*--fit-inset: [\\d.]+px [\\d.]+px [\\d.]+px ([\\d.]+)px`))![1]);
    expect(left(/\.f-pc\.is-exploded:not\(\.no-side\) \.stage-slot/)).toBeGreaterThan(left(/^\.f-pc \.stage-slot|\n\.f-pc \.stage-slot/));
    fireEvent.click(within(screen.getByRole("group", { name: "Parts and their temperatures now" })).getByRole("button", { name: /^Processor/ }));
    expect(await screen.findByRole("heading", { level: 1, name: /Ryzen 7 7800X3D/ })).toBeTruthy();
    expect(last("setHeat")).toBe(false);
    expect(last("setExploded")).toBe(false);
  });

  it("asks Rig a suggested question from the Ask Rig widget", async () => {
    render(<RigApp client={new DemoClient()} />);
    const asks = within(await screen.findByRole("group", { name: "Ask Rig" }));
    fireEvent.click(asks.getByRole("button", { name: "What should I upgrade first?" }));
    const side = within(await screen.findByRole("complementary", { name: "Ask" }));
    expect(side.getAllByText("What should I upgrade first?").length).toBeGreaterThan(0);
  });

  it("says there's nothing to look at on a PC without issues", async () => {
    const client = new DemoClient();
    const watch = client.watch.bind(client);
    client.watch = (id, cb) => watch(id, (pc) => cb({ ...pc, alerts: [], issues: [], cleanedAt: undefined }));
    render(<RigApp client={client} />);
    const todo = within((await screen.findByText("Things to look at")).closest("section")!);
    expect(await todo.findByText(/Nothing to look at\. Rig keeps watching while you use/)).toBeTruthy();
    expect(todo.queryByRole("list")).toBeNull();
    expect(todo.getByRole("button", { name: "Run a checkup" })).toBeTruthy();
  });
});
