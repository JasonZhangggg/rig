// A part on My PC fits the window: the 3D view takes the height left under the title, so the page doesn't scroll.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

let wide = true;
beforeEach(() => {
  location.hash = "";
  localStorage.clear();
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  vi.stubGlobal("innerHeight", 880);
  // The 3D view and the list beside it start 154px down the page, under the part's name, figures and tabs.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const top = this.matches(".part-stage, .part-split") ? 154 : 0;
    return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON() {} } as DOMRect;
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** The one rule the page reads from its stylesheet: whether the page is wide enough to have the list beside the view (pc.css). */
const sheet = document.head.appendChild(document.createElement("style"));

async function openBoard() {
  sheet.textContent = wide ? ".part-split { --beside: 1; }" : "";
  location.hash = "pc";
  render(<RigApp client={new DemoClient()} />);
  fireEvent.click(await screen.findByRole("button", { name: /^Motherboard/ }, { timeout: 10000 }));
  // The page opens on its facts; the board in 3D is on Slots.
  fireEvent.click(await screen.findByRole("tab", { name: "Slots" }, { timeout: 10000 }));
  await waitFor(() => expect(document.querySelector(".part-stage")).toBeTruthy());
  return document.querySelector<HTMLElement>(".part-stage")!;
}

describe("A part on My PC", { timeout: 25000 }, () => {
  it("sizes the 3D view to the window height left under the title", async () => {
    wide = true;
    const view = await openBoard();
    // 28px of the window stays under it, for its shadow and a little air.
    expect(view.style.height).toBe(`${880 - 154 - 28}px`);
  });

  it("leaves the 3D view's height to the page on a narrow window, where everything stacks", async () => {
    wide = false;
    const view = await openBoard();
    expect(view.style.height).toBe("");
  });
});
