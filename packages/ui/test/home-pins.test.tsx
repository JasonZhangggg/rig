// Home's PC at the centre: a pin on each part something in Things to look at is about, a card beside the model that
// says what the picked thing is, and a stepper through them. The list, the pins and the card show the same pick. The
// sidebar is a plain brand row again: the PC's state is said on Home, not beside the menu as well.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const card = async () => within(await screen.findByRole("group", { name: "Picked from Things to look at" }));

describe("Home's pins and issue card", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("shows the issue a pin is on in the card beside the model", async () => {
    render(<RigApp client={new DemoClient()} />);
    await card();
    const pins = screen.getAllByRole("button", { name: /^(Problem|Needs a look|Worth knowing) on the [^:]+: .+$/ });
    expect(pins.length).toBeGreaterThan(0);
    const pin = pins[pins.length - 1];
    const [, title] = pin.getAttribute("aria-label")!.match(/^[^:]+: (.+)$/)!;
    fireEvent.click(pin);
    expect(pin.getAttribute("aria-pressed")).toBe("true");
    const c = await card();
    expect(c.getByText(title)).toBeTruthy();
  });

  it("says the part, the title, the reading and what to do, and nothing the list already says in full", async () => {
    render(<RigApp client={new DemoClient()} />);
    const c = await card();
    const el = screen.getByRole("group", { name: "Picked from Things to look at" });
    expect(c.getByText("Graphics card")).toBeTruthy();
    expect(c.getByText("Graphics card runs hotter than it used to")).toBeTruthy();
    expect(c.getByText(/^\d+° in Baldur's Gate 3 · usual \d+°$/)).toBeTruthy();
    expect(c.getByRole("button", { name: "Ask about it" })).toBeTruthy();
    // No paragraph: the finding's long why isn't on the card, nor under the list's rows.
    expect(el.textContent).not.toMatch(/Since |Dust/);
    const list = screen.getByText("Things to look at").closest("section")!;
    expect(list.textContent).not.toMatch(/Since |Dust|Each one slows/);
    // Each row is its title and what opening it does.
    const row = within(list).getByText("8 apps start with Windows").closest("button")!;
    expect(row.textContent).toBe("8 apps start with WindowsSee startup apps");
  });

  it("steps through every thing to look at, and the list follows", async () => {
    render(<RigApp client={new DemoClient()} />);
    const c = await card();
    const count = c.getByText(/^1 \/ \d+$/);
    const n = Number(count.textContent!.split("/")[1]);
    expect(n).toBeGreaterThan(1);
    const first = c.getByText((_, el) => !!el?.classList.contains("f-issue-title")).textContent;
    fireEvent.click(c.getByRole("button", { name: "Next" }));
    const after = await card();
    expect(after.getByText(`2 / ${n}`)).toBeTruthy();
    const second = after.getByText((_, el) => !!el?.classList.contains("f-issue-title")).textContent;
    expect(second).not.toBe(first);
    // The same thing is the one picked out in the list.
    const list = within(screen.getByText("Things to look at").closest("section")!);
    const picked = list.getAllByRole("button").find((b) => b.closest("[data-picked]"));
    expect(picked?.textContent).toContain(second);
    // Back past the first goes round to the last.
    fireEvent.click(after.getByRole("button", { name: "Previous" }));
    fireEvent.click((await card()).getByRole("button", { name: "Previous" }));
    expect((await card()).getByText(`${n} / ${n}`)).toBeTruthy();
  });
});

describe("The sidebar", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("names Rig and the PC, and leaves how the PC is doing to Home", async () => {
    render(<RigApp client={new DemoClient()} />);
    await card();
    const side = screen.getByRole("complementary", { name: "Main" });
    expect(within(side).getByRole("button", { name: /^Rig, .+, switch / })).toBeTruthy();
    expect(side.textContent).not.toMatch(/°|Running well|Not at its best|needs? a look/);
  });
});
