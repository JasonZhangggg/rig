// Customizing Home: hiding a widget keeps the page where it was and lets the tile fade out, the Undo note fades too,
// widgets added from the library light up once it closes, and the options and hint offer only what helps.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const customize = async () => {
  render(<RigApp client={new DemoClient()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Customize Home" }));
  return within(screen.getByRole("toolbar", { name: "Customize Home" }));
};
/** A press with the mouse: a click the browser counts, unlike one from Enter or Space on the button. */
const press = (el: HTMLElement) => fireEvent.click(el, { detail: 1 });
const tile = (id: string) => document.querySelector<HTMLElement>(`.dg[data-id="${id}"]`);

describe("hiding a widget on Home", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  // Hiding the first tile jumped the page about 1000px down to the next tile, taking the Undo target out of sight.
  it("moves focus to the next widget without scrolling the page", async () => {
    await customize();
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    press(screen.getByRole("button", { name: "Hide Your PC in 3D" }));
    await waitFor(() => expect(tile("model")).toBeNull());
    const next = document.activeElement as HTMLElement;
    expect(next.getAttribute("aria-label")).toMatch(/, place 1 of \d+$/);
    for (const [i, el] of focus.mock.contexts.entries()) if (el === next) expect(focus.mock.calls[i][0]).toEqual({ preventScroll: true });
    expect(scroll).not.toHaveBeenCalled();
  });

  it("brings the next widget into view when it was hidden from the keyboard", async () => {
    await customize();
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    const model = screen.getByRole("group", { name: /^Your PC in 3D, / });
    model.focus();
    fireEvent.keyDown(model, { key: "Delete" });
    expect(tile("model")).toBeNull();
    expect(scroll.mock.contexts).toContain(document.activeElement);
  });

  it("lets a widget pressed away with the mouse fade out first, and one hidden from the keyboard go at once", async () => {
    await customize();
    press(screen.getByRole("button", { name: "Hide Storage" }));
    // Still there for a moment, fading, and nothing on it takes a second press.
    expect(tile("storage")!.hasAttribute("data-leaving")).toBe(true);
    press(screen.getByRole("button", { name: "Hide Storage" }));
    await waitFor(() => expect(tile("storage")).toBeNull());
    expect(screen.getAllByText("Storage hidden. Add it back from Add widget.").length).toBeGreaterThan(0);
    // Enter or Space on the button: no fade.
    fireEvent.click(screen.getByRole("button", { name: "Hide Health" }));
    expect(tile("health")).toBeNull();
  });

  it("lets the Undo note fade out after Undo rather than vanish", async () => {
    const bar = await customize();
    fireEvent.click(screen.getByRole("button", { name: "Hide Storage" }));
    const note = document.querySelector<HTMLElement>(".dash-toast")!;
    fireEvent.click(within(note).getByRole("button", { name: "Undo" }));
    expect(bar.getByRole("button", { name: "Undo" })).toBeTruthy();
    expect(tile("storage")).toBeTruthy();
    expect(document.querySelector(".dash-toast")).toBe(note);
    expect(note.hasAttribute("data-leaving")).toBe(true);
    await waitFor(() => expect(document.querySelector(".dash-toast")).toBeNull());
  });
});

describe("adding widgets with the library's Add button", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); });
  afterEach(() => cleanup());

  // Add puts the widget at the end of Home, behind the library, and closing the library left no sign of where it went.
  it("lights up what was added once the library closes, and puts focus on the last of them", async () => {
    const bar = await customize();
    fireEvent.click(bar.getByRole("button", { name: /^Add widget/ }));
    const lib = within(screen.getByRole("dialog", { name: "Add widget" }));
    fireEvent.click(lib.getByRole("button", { name: "Add Right now" }));
    fireEvent.click(lib.getByRole("button", { name: "Add Recordings" }));
    expect(tile("live")!.hasAttribute("data-fresh")).toBe(false);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(tile("logs")!.hasAttribute("data-fresh")).toBe(true));
    expect(tile("live")!.hasAttribute("data-fresh")).toBe(true);
    expect(document.activeElement).toBe(tile("logs")!.querySelector(".dw"));
  });
});

describe("a widget's options", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); });
  afterEach(() => cleanup());

  it("offer a style only when there is more than one to pick from", async () => {
    await customize();
    fireEvent.click(screen.getByRole("button", { name: "Your PC in 3D options" }));
    expect(within(screen.getByRole("dialog", { name: "Your PC in 3D options" })).queryByRole("group", { name: "Style" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Health options" }));
    const health = within(screen.getByRole("dialog", { name: "Health options" }));
    expect(health.getAllByRole("button", { name: /^(Ring|Number)$/ })).toHaveLength(2);
  });

  // At 1024 wide the hint wrapped to a second line and the bar covered the first row's Hide and Options buttons.
  it("are named in a customize hint short enough for one line beside the bar's buttons", async () => {
    const bar = await customize();
    const hint = bar.getByText("Customizing Home").nextElementSibling!.textContent!;
    expect(hint.length).toBeLessThanOrEqual(40);
    expect(hint).toMatch(/drag/i);
  });
});
