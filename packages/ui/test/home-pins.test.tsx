// Home's PC at the centre: a pin on each part something in Things to look at is about, and a note on the model for the
// picked one that gives the part's figure, not the list's words again. The list, the pins and the note show the same
// pick, and what to do stays in the list. The sidebar is a plain brand row: the PC's state is said on Home.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const PIN = /^(Problem|Needs a look|Worth knowing) on the [^:]+: .+$/;
const list = () => within(screen.getByText("Things to look at").closest("section")!);
const picked = () => list().getAllByRole("button").find((b) => b.hasAttribute("data-picked"));

describe("Home's pins and note", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("picking a pin writes the part's figure on the model and picks its row in the list", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByRole("note");
    const pin = screen.getAllByRole("button", { name: PIN })[0];
    const [, part, title] = pin.getAttribute("aria-label")!.match(/^[^:]+ on the ([^:]+): (.+)$/)!;
    fireEvent.click(pin);
    expect(pin.getAttribute("aria-pressed")).toBe("true");

    // The list's row for it is the one picked, and it says what opening it does.
    const row = picked()!;
    expect(row.textContent).toContain(title);
    expect(within(row).getByText("Ask about it")).toBeTruthy();

    // The note names the part and gives the figures the row's sentence is about: lately, and the usual.
    const [, lately, usual] = row.textContent!.match(/at (\d+)°C lately, up from its usual (\d+)°C/)!;
    const note = within(screen.getByRole("note"));
    expect(note.getByText(new RegExp(`^${part}$`, "i"))).toBeTruthy();
    expect(note.getByText(`${lately}°`)).toBeTruthy();
    expect(note.getByText(`usual ${usual}°`)).toBeTruthy();
    // Not the list's words again, and no buttons of its own on Home: what to do is in the list.
    expect(screen.getByRole("note").textContent).not.toContain(title);
    expect(note.queryAllByRole("button")).toHaveLength(0);
    // Nothing steps through issues in the scene any more.
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  });

  it("moves through the issues from the list and the pins", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByRole("note");
    const rows = list().getAllByRole("button").filter((b) => b.classList.contains("f-todo-row"));
    expect(rows.length).toBeGreaterThan(1);
    const pin = screen.getAllByRole("button", { name: PIN })[0];
    const onPin = rows.find((r) => r.textContent!.includes(pin.getAttribute("aria-label")!.split(": ")[1]))!;
    const other = rows.find((r) => r !== onPin)!;

    // Moving to another row with the keyboard picks it; it's about no part, so the pin lets go and the note goes.
    fireEvent.focus(other);
    expect(picked()).toBe(other);
    expect(pin.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("note")).toBeNull();

    // The pin brings its own row back, and the note with it.
    fireEvent.click(pin);
    expect(picked()).toBe(onPin);
    expect(pin.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("note")).toBeTruthy();

    // And back to the list again.
    fireEvent.focus(other);
    expect(picked()).toBe(other);
    fireEvent.focus(onPin);
    expect(picked()).toBe(onPin);
    expect(screen.getByRole("note")).toBeTruthy();
  });
});

describe("The sidebar", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("names Rig and the PC, and leaves how the PC is doing to Home", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByRole("note");
    const side = screen.getByRole("complementary", { name: "Main" });
    expect(within(side).getByRole("button", { name: /^Rig, .+, switch / })).toBeTruthy();
    expect(side.textContent).not.toMatch(/°|Running well|Not at its best|needs? a look/);
  });
});
