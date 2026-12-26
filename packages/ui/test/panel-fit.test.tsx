// A panel's values stay whole: no word cut in two, no number parted from its unit, and a table that doesn't fit takes
// another shape. jsdom lays nothing out, so what's read here is the rules that make it so, on the panels as drawn. Whether
// words really fit or overlap at a width only a browser can say.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import postcss, { type AtRule, type Container } from "postcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UnitFacts } from "@rig/core";
import { i713700k, i79700 } from "../../core/test/fixtures/units/cpu";
import { jasonRam } from "../../core/test/fixtures/units/ram";
import { z370 } from "../../core/test/fixtures/units/motherboard";
import { computed } from "./cascade";
import { openPart, WithUnits } from "./part-units";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");
const { Words } = await import("../src/components/sheet/Words");

vi.setConfig({ testTimeout: 40_000 });
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const AMOUNT = /(?<![\w.,])\d[\d.,]* (?:MHz|MT\/s|GT\/s|[KMGT]B(?:\/s)?|W|V|rpm|ns|ms|mA)(?![\w/])/;

/** Every value in a panel that could be cut: where a word may break anywhere, or an amount may part from its unit. */
function cuts(panel: Element, width: number): string[] {
  const out: string[] = [];
  const kept: Record<string, Map<Element, string | undefined>> = { "overflow-wrap": new Map(), "word-break": new Map(), "white-space": new Map() };
  const inherited = (el: Element | null, prop: string): string | undefined => { if (!el) return; const at = kept[prop]; if (!at.has(el)) at.set(el, computed(el, prop, { width, page: width }) ?? inherited(el.parentElement, prop)); return at.get(el); };
  for (const el of panel.querySelectorAll("td, dd, th, .ps-pairs > *, .ps-pairs b, .nb")) {
    if (inherited(el, "overflow-wrap") === "anywhere" || /break-/.test(inherited(el, "word-break") ?? "")) out.push(`breaks anywhere: ${el.textContent}`);
    for (const n of el.childNodes) if (n.nodeType === Node.TEXT_NODE && AMOUNT.test(n.textContent!) && inherited(el, "white-space") !== "nowrap") out.push(`parts from its unit: ${n.textContent}`);
  }
  return out;
}

async function panel(part: string, units: UnitFacts[], door: string) {
  await openPart(RigApp, part, new WithUnits(units));
  fireEvent.click(await waitFor(() => { const b = [...document.querySelectorAll<HTMLElement>('button[aria-haspopup="dialog"]')].find((x) => `${x.textContent} ${x.getAttribute("aria-label")}`.includes(door) && !x.closest("[inert]")); expect(b).toBeTruthy(); return b!; }));
  return screen.findByRole("dialog");
}

describe("a part's panel", () => {
  // One kind of core's figures ran together in wrapped lines: "Kind Core  Cores 8  Threads 8  Base 3000 MHz".
  it("says an i7-9700's cores as rows, a name and its value on each, not a table of eight alike rows", async () => {
    const at = await panel("cpu", [i79700], "Each kind of core");
    expect(within(at).queryByRole("table")).toBeNull();
    const facts = [...at.querySelectorAll('[data-table="Layout"] .ps-row')].map((r) => [r.querySelector("dt")!.textContent, r.querySelector("dd")!.textContent]);
    expect(facts).toEqual(expect.arrayContaining([["Cores", "1 to 8"], ["Threads", "0 to 7"], ["L2", "256 KB"], ["L3", "12 MB"]]));
    // The headings say enough: no sentence under them.
    for (const h of at.querySelectorAll(".ps-big > h3")) expect(h.nextElementSibling!.tagName).toBe("DIV");
    for (const width of [472, 340]) expect(cuts(at, width)).toEqual([]);
  });

  it("copies every row of a table it shows in fewer", async () => {
    const wrote: string[] = [];
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText: async (t: string) => { wrote.push(t); } } }));
    const at = await panel("cpu", [i79700], "Each kind of core");
    fireEvent.click(within(at).getByRole("button", { name: /^Copy all/ }));
    await waitFor(() => expect(wrote).toHaveLength(1));
    expect(wrote[0]).toMatch(/^Core\tKind\tThreads\tL2 group\tL2 KB/m);
    for (let i = 1; i <= 8; i++) expect(wrote[0]).toMatch(new RegExp(`^${i}\tCore\t${i - 1}\t`, "m"));
  });

  it("stands a few kinds side by side, a column each, and scrolls in itself where they don't fit", async () => {
    const at = await panel("cpu", [i713700k], "Each kind of core"), layout = within(at).getByRole("table", { name: "Layout" });
    expect(within(layout).getAllByRole("columnheader")).toHaveLength(4);
    const cell = within(layout).getByRole("cell", { name: "16 to 19" });
    expect(cell.closest("tr")!.querySelector("th")!.textContent).toBe("Threads");
    expect(computed(layout.parentElement!, "overflow-x", { width: 1280 })).toBe("auto");
    // What each row is stays in view as it scrolls.
    expect(computed(cell.closest("tr")!.querySelector("th")!, "position", { width: 1280 })).toBe("sticky");
    for (const width of [900, 472, 340]) expect(cuts(at, width)).toEqual([]);
  });

  it("keeps the slots' long rows whole", async () => {
    const at = await panel("motherboard", [z370], "Every slot");
    for (const width of [900, 472, 340]) expect(cuts(at, width)).toEqual([]);
  });

  it("shows what unlike sticks were sold as by slot, whole", async () => {
    const [all, a, b] = JSON.parse(JSON.stringify(jasonRam)) as UnitFacts[];
    b.facts["ram.part"] = "CMK16GX4M2B3000C16-LONGER";
    const main = await openPart(RigApp, "ram", new WithUnits([all, a, b]));
    const by = main.querySelector('[aria-label="Memory slots"]')!;
    expect(by.textContent).toContain("CMK16GX4M2B3000C15"); expect(by.textContent).toContain("CMK16GX4M2B3000C16-LONGER");
    for (const width of [900, 640, 340]) expect(cuts(by, width)).toEqual([]);
    // With no room for its columns each stick is its name with its values under it.
    expect(computed(by.querySelector("tbody tr")!, "display", { width: 640, page: 640 })).toBe("flex");
  });
});

describe("the words of a value", () => {
  it("hold a number to its unit and a run of timings together, and let a path go on after its marks", () => {
    const { container } = render(<Words text="Runs x4 at 16.0 GT/s, 16-18-18-38, from HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet" />);
    expect([...container.querySelectorAll(".nb")].map((e) => e.textContent)).toEqual(["16.0 GT/s", "16-18-18-38"]);
    expect(computed(container.querySelector(".nb")!, "white-space")).toBe("nowrap");
    expect(container.querySelectorAll("wbr").length).toBeGreaterThan(2);
    expect(container.textContent).toBe("Runs x4 at 16.0 GT/s, 16-18-18-38, from HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet");
  });
});

describe("the stylesheets", () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "../src/styles");
  const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".css"));
  /** Cells, values and everything a part's page and its panels are built from. */
  const VALUE = /(?:^|[\s>(,])(?:td|dd|th)\b|\.(?:ps|lv|hr|lp|tim|stick|mem|bl|watt|budget|sound)-/;

  it("let no value break anywhere in a word", () => {
    const bad: string[] = [];
    for (const f of files) postcss.parse(readFileSync(join(dir, f), "utf8")).walkDecls(/^(overflow-wrap|word-wrap|word-break)$/, (d) => {
      const sel = (d.parent as Container & { selector?: string }).selector ?? "";
      if (/^(anywhere|break-all|break-word)$/.test(d.value) && !(d.prop !== "word-break" && d.value === "break-word") && VALUE.test(sel)) bad.push(`${f}: ${sel} { ${d.prop}: ${d.value} }`);
    });
    expect(bad).toEqual([]);
  });

  it("never turn a panel's table into lines of names and values run together", () => {
    const at: string[] = [];
    postcss.parse(readFileSync(join(dir, "pages/part-sheet.css"), "utf8")).walkRules(/\.ps-data/, (r) => { if ((r.parent as AtRule).name === "container") at.push(r.selector); });
    expect(at).toEqual([]);
  });
});
