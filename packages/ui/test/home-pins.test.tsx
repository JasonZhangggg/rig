// Home's PC: a pin on each part something in Things to look at is about. Pointing at a pin names what it's about;
// pressing it picks that thing in the list and opens a small card beside the pin with what to do and Mark done. The
// sidebar is a plain brand row: the PC's state is said on Home, not beside the menu as well.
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

  // A red dot on the model said nothing on hover or on click.
  it("says what a pin is about when it's pressed, picks it in Things to look at, and can mark it done", async () => {
    render(<RigApp client={new DemoClient()} />);
    await home();
    const pins = screen.getAllByRole("button", { name: /^(Problem|Needs a look|Worth knowing) on the [^:]+: .+$/ });
    expect(pins.length).toBeGreaterThan(0);
    const pin = pins[pins.length - 1];
    const [, part, title] = pin.getAttribute("aria-label")!.match(/^[^:]+ on the ([^:]+): (.+)$/)!;
    fireEvent.click(pin);
    expect(pin.getAttribute("aria-expanded")).toBe("true");
    const card = within(screen.getByRole("group", { name: `On the ${part}` }));
    expect(card.getByText(title)).toBeTruthy();
    const list = within(screen.getByText("Things to look at").closest("section")!);
    expect(list.getAllByRole("button").find((b) => b.closest("[data-picked]"))?.textContent).toContain(title);
    // No big card over the model on Home: the pin's own small one says it.
    expect(screen.queryByRole("group", { name: "Picked from Things to look at" })).toBeNull();
    fireEvent.click(card.getByRole("button", { name: /Mark done/ }));
    expect(screen.queryByRole("group", { name: `On the ${part}` })).toBeNull();
    expect(list.queryByText(title)).toBeNull();
    expect(await screen.findByText(`Marked done: ${title}`)).toBeTruthy();
  });

  // On a phone the card beside the pin ran off the right edge, so Close and the end of each line were cut off.
  it("opens what a pin is about as a sheet on a phone, with Close, and goes back to the pin", async () => {
    const was = { matchMedia: window.matchMedia, innerWidth: window.innerWidth };
    const query = (q: string) => ({ matches: /max-width: 559px/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false });
    Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: query });
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 390 });
    try {
      render(<RigApp client={new DemoClient()} />);
      await home();
      const pin = screen.getAllByRole("button", { name: /^(Problem|Needs a look|Worth knowing) on the [^:]+: .+$/ })[0];
      const [, part, title] = pin.getAttribute("aria-label")!.match(/^[^:]+ on the ([^:]+): (.+)$/)!;
      fireEvent.click(pin);
      const sheet = within(await screen.findByRole("dialog", { name: part.charAt(0).toUpperCase() + part.slice(1) }));
      expect(sheet.getByText(title)).toBeTruthy();
      expect(sheet.getAllByRole("button", { name: /Mark done/ }).length).toBeGreaterThan(0);
      // Not also beside the pin, where it doesn't fit.
      expect(screen.queryByRole("group", { name: `On the ${part}` })).toBeNull();
      fireEvent.click(sheet.getByRole("button", { name: "Close" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(pin);
    } finally {
      Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: was.matchMedia });
      Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: was.innerWidth });
    }
  });

  // Tab went through the pins and the parts at the bottom, then jumped back up to the views drawn at the top.
  it("takes the keyboard through the 3D view's buttons first, as they're read from the top", async () => {
    render(<RigApp client={new DemoClient()} />);
    await home();
    const tile = screen.getByRole("region", { name: /in 3D$/ });
    const order = [...tile.querySelectorAll<HTMLElement>("button, a[href]")].map((e) => e.getAttribute("aria-label") ?? e.textContent);
    expect(order.slice(0, 3)).toEqual(["Heat", "Exploded", "Open 3D view"]);
    expect(order.length).toBeGreaterThan(3);
  });

  it("names what a pin is about while the pointer is on it", async () => {
    // jsdom has no PointerEvent: a mouse event with a pointer type stands in.
    if (!("PointerEvent" in window)) {
      class PointerEvent extends MouseEvent {
        pointerType: string;
        constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerType = init.pointerType ?? "mouse"; }
      }
      Object.assign(window, { PointerEvent });
    }
    render(<RigApp client={new DemoClient()} />);
    await home();
    const pin = screen.getAllByRole("button", { name: /^(Problem|Needs a look|Worth knowing) on the [^:]+: .+$/ })[0];
    const [, title] = pin.getAttribute("aria-label")!.match(/^[^:]+: (.+)$/)!;
    const at = pin.closest(".f-pin-at")!;
    expect(at.textContent).not.toContain(title);
    fireEvent.pointerEnter(pin, { pointerType: "mouse" });
    expect(at.textContent).toContain(title);
    fireEvent.pointerLeave(pin, { pointerType: "mouse" });
    expect(at.textContent).not.toContain(title);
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
    expect(within(side).getByRole("button", { name: /^Rig .+, switch / })).toBeTruthy();
    expect(side.textContent).not.toMatch(/°|running well|at its best|needs? a look/);
  });
});
