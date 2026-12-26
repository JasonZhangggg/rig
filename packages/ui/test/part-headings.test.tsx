// Moving by headings through a part's page: its name, then a heading for each tab's content, one level down, with no
// level skipped and nothing said twice. Before, the Manual tab went from the name straight to small h3s, the Heat,
// Specs and BIOS tabs had no heading at all, and the power supply was "Power supply" three times over.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

/** The page's headings in reading order, as "h2 Ask Rig". */
const headings = () => [...document.querySelector("main")!.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((h) => `${h.tagName.toLowerCase()} ${h.textContent!.trim()}`);

describe("A part's headings", { timeout: 60000 }, () => {
  it("go one level at a time on every part's every tab, with a heading for each tab's content", async () => {
    location.hash = "pc";
    render(<RigApp client={new DemoClient()} />);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const parts = (await screen.findAllByRole("button", {}, { timeout: 10000 })).filter((b) => b.dataset.part).map((b) => b.dataset.part!);
    expect(parts).toEqual(expect.arrayContaining(["cpu", "gpu", "motherboard", "psu"]));
    const skipped: string[] = [];
    let visited = 0;
    for (const part of parts) {
      await act(async () => { location.hash = `pc/${part}`; window.dispatchEvent(new HashChangeEvent("hashchange")); });
      const name = (await screen.findByRole("heading", { level: 1 })).textContent!;
      // The page's own tabs. A page can have more inside one, for its places.
      const tabs = () => { const row = screen.queryByRole("tablist", { name: /details$/ }); return row ? within(row).getAllByRole("tab") : []; };
      for (const tab of tabs().map((t) => t.textContent!)) {
        fireEvent.click(tabs().find((t) => t.textContent === tab)!);
        visited++;
        // The manual tab reads its manuals first.
        await waitFor(() => expect(within(document.querySelector<HTMLElement>(".part-body")!).queryAllByRole("heading", { level: 2 }).length).toBeGreaterThan(0));
        const list = headings();
        expect(list[0]).toBe(`h1 ${name}`);
        list.forEach((h, i) => { if (i && +h[1] > +list[i - 1][1] + 1) skipped.push(`${part} ${tab}: ${list[i - 1]} > ${h}`); });
        expect(list.filter((h) => h === `h2 ${name}`)).toEqual([]);
      }
    }
    expect(visited).toBeGreaterThan(15);
    expect(skipped).toEqual([]);
  });

  it("never says the power supply's name again under it", async () => {
    location.hash = "pc/psu";
    render(<RigApp client={new DemoClient()} />);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    await screen.findByRole("heading", { level: 1, name: "Power supply" });
    expect(headings().slice(0, 2)).toEqual(["h1 Power supply", "h2 Specs"]);
    expect(headings().slice(1).filter((h) => /power supply/i.test(h))).toEqual([]);
  });
});
