// Moving between pages: a page picked with the pointer fades in, and the keyboard and Back land at once. How the
// fade looks is in shell.css (navigation-motion.test.mjs); this is when it runs.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const side = () => within(screen.getByRole("navigation", { name: "Main" }));
const main = () => document.getElementById("main")!;
const arriving = () => main().hasAttribute("data-enter");

/** Picks a page in the sidebar the way a mouse does: a press, then a click. */
async function point(name: RegExp) {
  const link = side().getByRole("link", { name });
  fireEvent.pointerDown(link);
  fireEvent.click(link);
  await waitFor(() => expect(location.hash).toBe(link.getAttribute("href")));
}
/** Picks a page in the sidebar with the keyboard: Enter on its link. */
async function key(name: RegExp) {
  const link = side().getByRole("link", { name });
  link.focus();
  fireEvent.keyDown(link, { key: "Enter" });
  fireEvent.click(link);
  await waitFor(() => expect(location.hash).toBe(link.getAttribute("href")));
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

describe("arriving on a page", () => {
  it("fades in a page picked with the pointer, and only that once", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    expect(arriving()).toBe(false);
    await point(/^Changes/);
    expect(arriving()).toBe(true);
    // The fade ends and the mark comes off, so nothing later on the page starts it again.
    act(() => { main().dispatchEvent(Object.assign(new Event("animationend", { bubbles: true }), { animationName: "route-in" })); });
    expect(arriving()).toBe(false);
  });

  it("lands at once on a page picked with the keyboard, and on Back", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await key(/^Changes/);
    expect(arriving()).toBe(false);
    await point(/^Ask/);
    act(() => { main().dispatchEvent(Object.assign(new Event("animationend", { bubbles: true }), { animationName: "route-in" })); });
    await act(async () => { history.back(); await new Promise((r) => setTimeout(r, 30)); });
    expect(location.hash).toBe("#changes");
    expect(arriving()).toBe(false);
  });

  it("keeps a page's own tabs still: My PC's Upgrades is the same page", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await point(/^My PC/);
    act(() => { main().dispatchEvent(Object.assign(new Event("animationend", { bubbles: true }), { animationName: "route-in" })); });
    const tab = within(await screen.findByRole("navigation", { name: "My PC" })).getByRole("link", { name: "Upgrades" });
    fireEvent.pointerDown(tab);
    fireEvent.click(tab);
    await waitFor(() => expect(location.hash).toBe("#upgrades"));
    expect(arriving()).toBe(false);
  });
});
