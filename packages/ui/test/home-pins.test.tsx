// Home's PC: a pin on each part something in Things to look at is about. Picking a pin picks that thing in the list,
// where it's said in full; there's no card over the model. The sidebar is a plain brand row: the PC's state is said
// on Home, not beside the menu as well.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const home = () => screen.findByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening)$/ });

describe("Home's pins", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("names each part beside the PC in short, on one line, with the full name kept for hover", async () => {
    render(<RigApp client={new DemoClient()} />);
    await home();
    const list = within(screen.getByRole("group", { name: "Parts and their temperatures now" }));
    expect(list.getByText("RTX 4070 Super").getAttribute("title")).toBe("NVIDIA GeForce RTX 4070 SUPER");
    expect(list.getByText("Ryzen 7 7800X3D")).toBeTruthy();
    expect(list.getByText("B650 Tomahawk")).toBeTruthy();
  });

  it("picks the thing a pin is on in Things to look at, with no card over the model", async () => {
    render(<RigApp client={new DemoClient()} />);
    await home();
    const pins = screen.getAllByRole("button", { name: /^(Problem|Needs a look|Worth knowing) on the [^:]+: .+$/ });
    expect(pins.length).toBeGreaterThan(0);
    const pin = pins[pins.length - 1];
    const [, title] = pin.getAttribute("aria-label")!.match(/^[^:]+: (.+)$/)!;
    fireEvent.click(pin);
    expect(pin.getAttribute("aria-pressed")).toBe("true");
    const list = within(screen.getByText("Things to look at").closest("section")!);
    expect(list.getAllByRole("button").find((b) => b.closest("[data-picked]"))?.textContent).toContain(title);
    expect(screen.queryByRole("group", { name: "Picked from Things to look at" })).toBeNull();
  });

  it("says each thing to look at as its title and what opening it does, and no paragraph", async () => {
    render(<RigApp client={new DemoClient()} />);
    await home();
    const list = screen.getByText("Things to look at").closest("section")!;
    expect(within(list).getByText("Graphics card runs hotter than it used to")).toBeTruthy();
    expect(list.textContent).not.toMatch(/Since |Dust|Each one slows/);
    const row = within(list).getByText("8 apps start with Windows").closest("button")!;
    expect(row.textContent).toBe("8 apps start with WindowsSee startup apps");
  });
});

describe("The sidebar", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("names Rig and the PC, and leaves how the PC is doing to Home", async () => {
    render(<RigApp client={new DemoClient()} />);
    await home();
    const side = screen.getByRole("complementary", { name: "Main" });
    expect(within(side).getByRole("button", { name: /^Rig, .+, switch / })).toBeTruthy();
    expect(side.textContent).not.toMatch(/°|running well|at its best|needs? a look/);
  });
});
