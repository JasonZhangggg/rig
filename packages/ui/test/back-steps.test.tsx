// Back goes one step: from a part, a game, a recording or a Settings section to where the person was, scrolled where
// they left it, with the keyboard on what they pressed. A new page starts at its top.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

/** The window's scroll, as a person would move it. */
let y = 0;
const scrollTo = (to: number) => { y = to; window.dispatchEvent(new Event("scroll")); };

async function open(route: string) {
  await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); });
}
async function back() {
  await act(async () => { history.back(); await new Promise((r) => setTimeout(r, 30)); });
}

beforeEach(() => {
  location.hash = ""; localStorage.clear(); y = 0;
  Object.defineProperty(window, "scrollY", { configurable: true, get: () => y });
  window.scrollTo = ((_x: number, to: number) => { y = to; }) as typeof window.scrollTo;
});
afterEach(() => { cleanup(); Object.defineProperty(window, "scrollY", { configurable: true, value: 0 }); });

describe("Back from a part", () => {
  it("lands where the parts list was scrolled, with the keyboard on that part's row, and All parts is the same step", { timeout: 20000 }, async () => {
    location.hash = "pc";
    render(<RigApp client={new DemoClient()} />);
    const row = await screen.findByRole("button", { name: /^Memory/ }, { timeout: 10000 });
    scrollTo(300);
    fireEvent.click(row);
    await screen.findByRole("button", { name: "All parts" });
    await waitFor(() => expect(location.hash).toMatch(/^#pc\/./));
    expect(y).toBe(0);
    const steps = history.length;
    fireEvent.click(screen.getByRole("button", { name: "All parts" }));
    await waitFor(() => expect(location.hash).toBe("#pc"));
    await waitFor(() => expect(y).toBe(300));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Memory/ }));
    // All parts went back a step rather than adding one, so the browser's Back leaves My PC.
    expect(history.length).toBe(steps);
  });
});

describe("Back from a game", () => {
  it("puts the game in the address, and the browser's Back returns to the list where it was", async () => {
    location.hash = "games";
    render(<RigApp client={new DemoClient()} />);
    const list = await screen.findByRole("list", { name: "Games" });
    scrollTo(640);
    const first = within(list).getAllByRole("button")[0];
    const label = first.getAttribute("aria-label") ?? first.textContent;
    fireEvent.click(first);
    await waitFor(() => expect(location.hash).toMatch(/^#games\/[a-z0-9-]+$/));
    await screen.findByRole("button", { name: /All games/ });
    expect(y).toBe(0);
    // The row that was pressed is gone; the keyboard goes to the page, not the body.
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById("main")));
    await back();
    expect(location.hash).toBe("#games");
    const again = await screen.findByRole("list", { name: "Games" });
    await waitFor(() => expect(y).toBe(640));
    await waitFor(() => expect(document.activeElement).toBe(within(again).getAllByRole("button").find((b) => (b.getAttribute("aria-label") ?? b.textContent) === label)));
  });
});

describe("Back in Settings", () => {
  it("steps back to the section before, with the keyboard on the section picked", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("settings");
    const nav = within(await screen.findByRole("navigation", { name: "Settings sections" }));
    fireEvent.click(nav.getByRole("button", { name: "Notifications" }));
    await screen.findByRole("region", { name: "Notifications" });
    expect(location.hash).toBe("#settings/notifications");
    fireEvent.click(nav.getByRole("button", { name: "About" }));
    await screen.findByRole("region", { name: "About" });
    await back();
    expect(await screen.findByRole("region", { name: "Notifications" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(nav.getByRole("button", { name: "About" })));
  });
});

describe("Back to Events", () => {
  it("keeps the older days that were opened, and where the log was scrolled", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("events");
    const list = await screen.findByRole("region", { name: "Log" });
    await within(list).findAllByText("The graphics driver stopped and recovered");
    fireEvent.click(within(list).getByRole("button", { name: /^Show older/ }));
    const days = within(list).getAllByRole("region").length;
    expect(days).toBeGreaterThan(5);
    scrollTo(900);
    fireEvent.click(screen.getByRole("link", { name: /^Home/ }));
    await waitFor(() => expect(location.hash).toBe("#overview"));
    await screen.findByText(/Things to look at/i);
    await back();
    const again = await screen.findByRole("region", { name: "Log" });
    await within(again).findAllByText("The graphics driver stopped and recovered");
    expect(within(again).getAllByRole("region")).toHaveLength(days);
    await waitFor(() => expect(y).toBe(900));
  });
});

describe("The phone menu", () => {
  it("holds the page still while it's open, through the same lock dialogs use, and lets go when it closes", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("max-width: 760px"), media: q, addEventListener() {}, removeEventListener() {} }));
    try {
      render(<RigApp client={new DemoClient()} />);
      await screen.findByText(/Things to look at/i);
      fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
      await screen.findByRole("dialog", { name: "Main" });
      expect(document.documentElement.style.overflow).toBe("hidden");
      expect(document.documentElement.style.overscrollBehavior).toBe("none");
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Main" })).toBeNull());
      expect(document.documentElement.style.overflow).toBe("");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
