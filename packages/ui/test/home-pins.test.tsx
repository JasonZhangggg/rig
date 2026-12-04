// Home's PC at the centre: a pin on each part something in Things to look at is about, and nothing else written on the
// model. Picking a pin picks its row in the list, which gives the figure the issue is about; picking a row in
// Temperatures now lights that part. The pins, the list and the rows share one pick. The sidebar is a plain brand row:
// the PC's state is said on Home.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { DemoClient } from "@rig/core/demo";

const sceneCalls: [string, unknown[]][] = [];
vi.mock("../src/scene", () => ({
  createScene: () => new Proxy({}, { get: (_t, k) => (...a: unknown[]) => { sceneCalls.push([String(k), a]); } }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const PIN = /^(Problem|Needs a look|Worth knowing) on the [^:]+: .+$/;
const list = () => within(screen.getByText("Things to look at").closest("section")!);
const picked = () => list().getAllByRole("button").find((b) => b.hasAttribute("data-picked"));
const now = () => within(screen.getByRole("region", { name: "Temperatures now" }));
const lit = () => sceneCalls.filter(([k]) => k === "mark").at(-1)?.[1][0];

describe("Home's pins and cards", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; sceneCalls.length = 0; });
  afterEach(() => cleanup());

  it("picking a pin picks its row in the list, which gives the figure, and nothing is written on the model", async () => {
    render(<RigApp client={new DemoClient()} />);
    const pin = (await screen.findAllByRole("button", { name: PIN }))[0];
    const [, title] = pin.getAttribute("aria-label")!.match(/^[^:]+ on the [^:]+: (.+)$/)!;
    fireEvent.click(pin);
    expect(pin.getAttribute("aria-pressed")).toBe("true");

    // The list's row for it is the one picked: its words, the reading it's about and the usual, and what to do.
    const row = picked()!;
    expect(row.textContent).toContain(title);
    const [, lately, usual] = row.textContent!.match(/at (\d+)°C lately, up from its usual (\d+)°C/)!;
    expect(within(row).getByText(`${lately}°`)).toBeTruthy();
    expect(within(row).getByText(`usual ${usual}°`)).toBeTruthy();
    expect(within(row).getByText("Ask about it")).toBeTruthy();

    // The model carries only pins: no note, no figures.
    const hero = screen.getByRole("link", { name: "Open 3D view" }).closest("section")!;
    expect(screen.queryByRole("note")).toBeNull();
    expect(within(hero).queryAllByText(/\d+°/)).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  });

  it("moves through the issues from the list and the pins", async () => {
    render(<RigApp client={new DemoClient()} />);
    const pin = (await screen.findAllByRole("button", { name: PIN }))[0];
    const rows = list().getAllByRole("button").filter((b) => b.classList.contains("f-todo-row"));
    expect(rows.length).toBeGreaterThan(1);
    const onPin = rows.find((r) => r.textContent!.includes(pin.getAttribute("aria-label")!.split(": ")[1]))!;
    const other = rows.find((r) => r !== onPin)!;

    fireEvent.click(pin);
    expect(picked()).toBe(onPin);

    // Moving to another row with the keyboard picks it; it's about no part, so the pin lets go and the figure goes with it.
    fireEvent.focus(other);
    expect(picked()).toBe(other);
    expect(pin.getAttribute("aria-pressed")).toBe("false");
    expect(within(onPin).queryByText(/^usual /)).toBeNull();

    // The pin brings its own row back.
    fireEvent.click(pin);
    expect(picked()).toBe(onPin);
    expect(pin.getAttribute("aria-pressed")).toBe("true");
  });

  it("picking a part in Temperatures now lights it on the model, and its pin too when something is about it", async () => {
    render(<RigApp client={new DemoClient()} />);
    const pin = (await screen.findAllByRole("button", { name: PIN }))[0];
    const part = pin.getAttribute("aria-label")!.match(/^[^:]+ on the ([^:]+):/)![1];
    // The column says the figures are from now, so they never seem to disagree with the issue's reading in a game.
    expect(now().getByText("Live")).toBeTruthy();

    const cpu = now().getByRole("button", { name: /^Processor \d+°$/ });
    fireEvent.click(cpu);
    expect(cpu.getAttribute("aria-pressed")).toBe("true");
    expect(lit()).toBe("cpu");
    // Nothing in the list is about the processor, so no row is picked and the pin stays down.
    expect(picked()).toBeUndefined();
    expect(pin.getAttribute("aria-pressed")).toBe("false");

    // The part the pin is on: its row in the list and its pin are picked with it.
    const gpu = now().getAllByRole("button").find((b) => b.textContent!.toLowerCase().startsWith(part))!;
    fireEvent.click(gpu);
    expect(gpu.getAttribute("aria-pressed")).toBe("true");
    expect(cpu.getAttribute("aria-pressed")).toBe("false");
    expect(pin.getAttribute("aria-pressed")).toBe("true");
    expect(picked()!.textContent).toContain(pin.getAttribute("aria-label")!.split(": ")[1]);

    // Again lets it go.
    fireEvent.click(gpu);
    expect(gpu.getAttribute("aria-pressed")).toBe("false");
    expect(lit()).toBeNull();
  });
});

describe("The sidebar", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("names Rig and the PC, and leaves how the PC is doing to Home", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findAllByRole("button", { name: PIN });
    const side = screen.getByRole("complementary", { name: "Main" });
    expect(within(side).getByRole("button", { name: /^Rig, .+, switch / })).toBeTruthy();
    expect(side.textContent).not.toMatch(/°|Running well|Not at its best|needs? a look/);
  });
});
