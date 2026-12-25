// What a part's page is for: the figure people look for first stands first, the table that matters most is right under it, and
// nothing on the page is a drawing or moves by itself.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { moving } from "./moving";
import { openPart } from "./part-units";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");

/** The page, its first figure, its first table or list, and its own stylesheet. */
const PAGES: [part: string, figure: string, first: string, css?: string][] = [
  ["cpu", "Clock now", "Boost", "lively-cpu.css"],
  ["gpu", "Temperature", "Chip"],
  ["ram", "Speed now", "Slots", "lively-memory.css"],
  ["motherboard", "Chipset", "Slots and ports", "lively-board.css"],
];

let motion: ReturnType<typeof moving>;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; motion = moving(); });
afterEach(() => { cleanup(); motion.done(); });

describe.each(PAGES)("the %s page", (part, figure, first, css) => {
  it("leads with its figures, then its main table, with no drawing and nothing that moves by itself", { timeout: 20_000 }, async () => {
    const body = (await openPart(RigApp, part, new DemoClient())).querySelector<HTMLElement>(".ps-body")!;
    expect(body.querySelector(".lv-figs dt")!.textContent).toBe(figure);
    expect(body.querySelector("h2")!.textContent).toBe(first);
    expect(body.querySelector(".lv-figs")!.compareDocumentPosition(body.querySelector("h2")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // What's left are icons, and a sensor's own last minutes as a line.
    expect([...body.querySelectorAll("svg")].filter((s) => s.getAttribute("viewBox") !== "0 0 16 16" && !s.classList.contains("ps-spark")).map((s) => s.outerHTML.slice(0, 80))).toEqual([]);
    expect(body.querySelector("canvas, img")).toBeNull();
    expect(motion.held()).toBe(0);
  });
  it.runIf(css)("has no animation in its styles", () => {
    expect(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/styles/pages", css!), "utf8")).not.toMatch(/@keyframes|animation|transition|will-change/);
  });
});
