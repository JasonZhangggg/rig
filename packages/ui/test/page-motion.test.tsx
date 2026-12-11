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

const { RigApp, Splash } = await import("../src/App");

const side = () => within(screen.getByRole("navigation", { name: "Main" }));
const main = () => document.getElementById("main")!;
const arriving = () => main().hasAttribute("data-enter");

/** Picks a page in the sidebar the way a mouse does: a press, then a click. */
async function point(name: RegExp) {
  const link = side().getByRole("link", { name });
  fireEvent.pointerDown(link);
  fireEvent.click(link);
  await waitFor(() => expect(link.getAttribute("aria-current")).toBe("page"));
}
/** Picks a page in the sidebar with the keyboard: Enter on its link. */
async function key(name: RegExp) {
  const link = side().getByRole("link", { name });
  link.focus();
  fireEvent.keyDown(link, { key: "Enter" });
  fireEvent.click(link);
  await waitFor(() => expect(link.getAttribute("aria-current")).toBe("page"));
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

// First in the file: the wait counts from the first message Rig shows.
describe("starting up", () => {
  it("holds back Loading for a moment, so a quick start never flashes it, but never a problem", async () => {
    const { container, unmount } = render(<Splash text="Reading your PC…" />);
    const first = container.querySelector(".splash") as HTMLElement;
    expect(first.classList.contains("splash-wait")).toBe(true);
    expect(parseInt(first.style.getPropertyValue("--splash-wait"))).toBeGreaterThan(200);
    unmount();
    render(<Splash text="Rig couldn't read this PC." retry={() => {}} />);
    expect(screen.getByRole("alert").classList.contains("splash-wait")).toBe(false);
    cleanup();
    // One that follows a message already on screen shows at once.
    await new Promise((r) => setTimeout(r, 300));
    render(<Splash text="Reading your PCs…" />);
    expect(screen.getByRole("status").classList.contains("splash-wait")).toBe(false);
  });

  it("fades the sidebar and page in once, the first time", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    const shell = document.querySelector(".shell-fpanel")!;
    expect(shell.hasAttribute("data-reveal")).toBe(true);
    act(() => { shell.querySelector(".fp-side")!.dispatchEvent(Object.assign(new Event("animationend", { bubbles: true }), { animationName: "shell-in" })); });
    expect(shell.hasAttribute("data-reveal")).toBe(false);
  });
});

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
    await waitFor(() => expect(tab.getAttribute("aria-current")).toBe("page"));
    expect(arriving()).toBe(false);
  });
});
