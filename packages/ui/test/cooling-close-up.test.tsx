// The fans page: every fan with its speed and its header where the board names it, and how the fans answer heat.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function openFans() {
  location.hash = "pc";
  render(<RigApp client={new DemoClient()} />);
  fireEvent.click(await screen.findByRole("button", { name: /^Cooling/ }, { timeout: 10000 }));
  return screen.findByRole("region", { name: "Fans now" }, { timeout: 10000 });
}

describe("The fans page", { timeout: 15000 }, () => {
  it("lists every fan with its speed, the board's first and the card's after", async () => {
    const now = await openFans();
    const lines = within(within(now).getByRole("list", { name: "Fans" })).getAllByRole("listitem").map((li) => li.textContent);
    expect(lines.slice(0, 4)).toEqual([1, 2, 3, 4].map((n) => expect.stringMatching(new RegExp(`^Fan ${n}, [\\d,]+ rpm of [\\d,]+ rpm$`))));
    expect(lines.slice(4).every((l) => /^CardGraphics \d, ([\d,]+ rpm of [\d,]+ rpm|stopped)$/.test(l!))).toBe(true);
    expect(within(now).getByText("The board doesn't say which header each fan is on.")).toBeTruthy();
  });

  it("says how the fans answered the processor's heat over the day", async () => {
    const now = await openFans();
    const says = await within(now).findByText(/^Your fastest fan (ran near [\d,]+ rpm with the processor at \d+°C, and [\d,]+ rpm at \d+°C|held near [\d,]+ rpm whatever)/, undefined, { timeout: 10000 });
    expect(within(now).getByRole("img", { name: says.textContent! })).toBeTruthy();
  });
});
