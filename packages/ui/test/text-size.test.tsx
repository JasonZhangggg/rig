// Settings, Text size, at its largest: the page is zoomed, so what Rig measures and what it sizes by the window have to
// allow for it. Without that the sidebar's grey mark sat under another page's name, and the sidebar ran past the window.
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); delete document.documentElement.dataset.text; });

describe("the largest text size", () => {
  it("keeps the grey mark under the page you're on", { timeout: 15_000 }, async () => {
    localStorage.setItem("rig.appearance.v1", JSON.stringify({ text: "larger" }));
    // Rows 32 high, 34 apart, as the page lays them out; what's measured comes 1.2 times as big.
    const z = 1.2;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const rows = [...document.querySelectorAll(".fp-group .fp-item")], k = rows.indexOf(this);
      const [x, y, w, h] = k < 0 ? [0, 0, 240, 600] : [12, 40 + k * 34, 216, 32];
      return { left: x * z, top: y * z, width: w * z, height: h * z, right: (x + w) * z, bottom: (y + h) * z, x: x * z, y: y * z, toJSON: () => ({}) };
    });
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "changes"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const rows = [...document.querySelectorAll<HTMLElement>(".fp-group .fp-item")];
    const at = rows.findIndex((r) => r.getAttribute("aria-current") === "page");
    expect(rows[at].textContent).toContain("Changes");
    const ink = document.querySelector<HTMLElement>(".fp-ink")!;
    await waitFor(() => {
      const [, x, y] = /translate\(([\d.]+)px, ([\d.]+)px\)/.exec(ink.style.transform)!.map(Number);
      expect([x, y, parseFloat(ink.style.width), parseFloat(ink.style.height)].map(Math.round)).toEqual([12, 40 + at * 34, 216, 32]);
    });
  });

  it("sizes nothing by the window without allowing for the text size", () => {
    const dir = join(__dirname, "../src/styles");
    const files = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith(".css"));
    const bare = files.flatMap((f) => readFileSync(join(dir, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/@(media|container)[^{]*\{/g, "").split("\n")
      .filter((l) => [...l.matchAll(/(?<![\w.-])(\d+(?:\.\d+)?)(?:d|s)?v[hw]\b(?! \/ var\(--z\))/g)].some((m) => Number(m[1]) > 10)).map((l) => `${f}: ${l.trim().slice(0, 90)}`));
    expect(bare).toEqual([]);
  });
});
