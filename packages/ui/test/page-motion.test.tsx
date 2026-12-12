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
    await act(async () => { history.back(); });
    await waitFor(() => expect(side().getByRole("link", { name: /^Changes/ }).getAttribute("aria-current")).toBe("page"));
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

describe("collapsing the sidebar", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); delete (HTMLElement.prototype as Partial<HTMLElement>).animate; });

  it("slides the page to its new place on a click, and moves it at once by keyboard", async () => {
    // The browser reports the sidebar's new width once it's laid out; here, its width in each layout.
    const resized: (() => void)[] = [];
    vi.stubGlobal("ResizeObserver", class { constructor(f: () => void) { resized.push(f); } observe() {} unobserve() {} disconnect() {} });
    const rect = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (!this.classList.contains("fp-side")) return rect.call(this);
      const width = document.querySelector(".shell-fpanel.mini") ? 56 : 240;
      return { width, height: 0, top: 0, left: 0, right: width, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    const slides: Keyframe[][] = [];
    HTMLElement.prototype.animate = function (this: HTMLElement, k: Keyframe[] | PropertyIndexedKeyframes | null) {
      if (this.id === "main") slides.push(k as Keyframe[]);
      return { cancel() {}, playState: "finished" } as unknown as Animation;
    };
    location.hash = "changes";
    render(<RigApp client={new DemoClient()} />);
    const collapse = await screen.findByRole("button", { name: "Collapse sidebar" });
    fireEvent.pointerDown(collapse);
    fireEvent.click(collapse);
    act(() => resized.forEach((f) => f()));
    // The page starts where it was, 184px to the right, and slides to its new place.
    expect(slides).toEqual([[{ transform: "translateX(184px)" }, { transform: "none" }]]);
    const expand = screen.getByRole("button", { name: "Expand sidebar" });
    expand.focus();
    fireEvent.keyDown(expand, { key: "Enter" });
    fireEvent.click(expand);
    act(() => resized.forEach((f) => f()));
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeTruthy();
    expect(slides).toHaveLength(1);
  });
});

describe("switching PCs", () => {
  it("marks the swap so the page dims a moment and the new name comes in, and not for the PC already open", async () => {
    location.hash = "changes";
    render(<RigApp client={new DemoClient()} />);
    const shell = () => document.querySelector(".shell-fpanel")!;
    const pickPC = async (name: RegExp) => {
      fireEvent.click(await screen.findByRole("button", { name: /switch (PC|laptop)/ }));
      fireEvent.click(screen.getByRole("menuitem", { name }));
    };
    await screen.findByRole("button", { name: /switch (PC|laptop)/ });
    await pickPC(/^Atlas/);
    expect(shell().hasAttribute("data-swap")).toBe(false);
    await pickPC(/^Pebble/);
    await waitFor(() => expect(screen.getByRole("button", { name: /^Rig Pebble/ })).toBeTruthy());
    expect(shell().hasAttribute("data-swap")).toBe(true);
    // The dim ends and the mark comes off.
    act(() => { shell().querySelector(".fp-main > .page")!.dispatchEvent(Object.assign(new Event("animationend", { bubbles: true }), { animationName: "pc-swap" })); });
    expect(shell().hasAttribute("data-swap")).toBe(false);
  });
});

describe("Settings' sections", () => {
  afterEach(() => { delete document.documentElement.dataset.motion; Element.prototype.scrollIntoView = () => {}; });

  it("scrolls to a section clicked in the sidebar, and jumps by keyboard or with reduced motion", async () => {
    const jumps: (ScrollIntoViewOptions | boolean | undefined)[] = [];
    Element.prototype.scrollIntoView = function (o?: ScrollIntoViewOptions | boolean) { jumps.push(o); };
    location.hash = "settings";
    render(<RigApp client={new DemoClient()} />);
    const nav = within(await screen.findByRole("navigation", { name: "Settings sections" }));
    await screen.findByRole("region", { name: "About" });
    jumps.length = 0;
    // A click (detail 1, as a mouse or a tap gives it) glides; Enter or Space on the button (detail 0) jumps.
    fireEvent.click(nav.getByRole("button", { name: "About" }), { detail: 1 });
    fireEvent.click(nav.getByRole("button", { name: "Units" }), { detail: 0 });
    document.documentElement.dataset.motion = "reduce";
    fireEvent.click(nav.getByRole("button", { name: "Account" }), { detail: 1 });
    expect(jumps).toEqual([{ block: "start", behavior: "smooth" }, { block: "start" }, { block: "start" }]);
  });
});

describe("the sidebar's mark for the page you're on", () => {
  afterEach(() => vi.restoreAllMocks());

  it("glides to a page picked with the pointer, and moves at once by keyboard", async () => {
    // Each row sits 40px under the one before, as the browser lays them out.
    const rect = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (!this.matches(".fp-group .fp-item")) return rect.call(this);
      const top = [...document.querySelectorAll(".fp-group .fp-item")].indexOf(this) * 40;
      return { width: 216, height: 32, top, left: 12, right: 228, bottom: top + 32, x: 12, y: top, toJSON: () => ({}) } as DOMRect;
    });
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    const ink = document.querySelector<HTMLElement>(".fp-ink")!;
    expect(ink.parentElement!.hasAttribute("data-ink")).toBe(true);
    // Home, the first row, is under it from the start, placed without a glide.
    expect(ink.style.transform).toBe("translate(12px, 0px)");
    expect(ink.style.transition).toBe("none");
    await point(/^Changes/);
    expect(ink.style.transform).toBe("translate(12px, 160px)");
    expect(ink.style.transition).toBe("");
    await key(/^Logs/);
    expect(ink.style.transform).toBe("translate(12px, 80px)");
    expect(ink.style.transition).toBe("none");
  });
});
