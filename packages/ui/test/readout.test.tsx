// Home's readout: the score with its tick bar, the verdict in words with the Slow or loud? check, and the live figures,
// each a way into its part. It leads every Home, a new one or a saved one, and its figures, never its words, are set in
// the mono face.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { DemoClient } from "@rig/core/demo";
import { classicDashboard, seedClassicHome } from "./classic-home";
import { serialize } from "../src/pages/overview/layout";

/** A saved Home without the 3D PC or the parts list, so nothing else on the page shows the live figures. */
function seedHomeWithoutThe3DPC() {
  const d = classicDashboard();
  localStorage.setItem("rig.dashboard.v1:demo", serialize({ ...d, widgets: d.widgets.map((w) => (w.kind === "model" || w.kind === "pc" ? { ...w, hidden: true } : w)), layouts: { lg: d.layouts.lg!.filter((c) => c.i !== "model" && c.i !== "pc") } }));
}

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const readout = async () => within(await screen.findByRole("region", { name: /^How .+ is doing$/ }));

describe("Home's readout", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("leads with the score, the verdict and the check, and shows each temperature once, in the parts list", async () => {
    render(<RigApp client={new DemoClient()} />);
    const r = await readout();
    expect(r.getByRole("img", { name: /^Health score \d+ of 100$/ }).textContent).toMatch(/^\d+Health$/);
    // One sentence in two tones: how the PC is doing, then the one thing to look at.
    expect(r.getByText("Atlas is running well.").parentElement!.textContent).toBe("Atlas is running well. One thing needs a look: graphics card runs hotter than it used to.");
    expect(r.getByRole("button", { name: "Slow or loud? Check now" })).toBeTruthy();
    // The parts list has the live figures, so neither the readout nor the 3D PC says them again.
    expect(r.queryByRole("group", { name: "Readings" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Temperatures" })).toBeNull();
    const parts = within(await screen.findByRole("list", { name: "Parts" }));
    await waitFor(() => expect(parts.getAllByText(/^\d+°$/).length).toBeGreaterThan(1));
    expect(within(screen.getByRole("region", { name: "Atlas in 3D" })).queryByText(/\d+°/)).toBeNull();
  });

  it("opens a figure's part in My PC, and space used on the drives", async () => {
    seedHomeWithoutThe3DPC();
    render(<RigApp client={new DemoClient()} />);
    const figures = within((await readout()).getByRole("group", { name: "Readings" })).getAllByRole("button").map((b) => b.textContent!.replace(/\d+[°%]$/, ""));
    expect(figures).toEqual(["Processor ", "Graphics card ", "Motherboard ", "Storage ", "Space used "]);
    fireEvent.click(within((await readout()).getByRole("group", { name: "Readings" })).getByRole("button", { name: /^Processor \d+°$/ }));
    expect(await screen.findByRole("button", { name: "Reset view" })).toBeTruthy();
    expect(location.hash).toBe("#pc");
    cleanup(); location.hash = "";
    seedHomeWithoutThe3DPC();
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click((await readout()).getByRole("button", { name: /^Space used \d+%$/ }));
    expect(await screen.findByRole("tab", { name: "Drives", selected: true })).toBeTruthy();
  });

  it("shows what holds the score down when the score is pointed at or focused", async () => {
    render(<RigApp client={new DemoClient()} />);
    fireEvent.focus((await readout()).getByRole("img", { name: /^Health score/ }));
    const card = within((await screen.findAllByRole("status")).find((el) => el.classList.contains("tip"))!);
    expect(card.getByText(/^Lowest scores?$/)).toBeTruthy();
  });

  it("leads a saved Home too, which keeps its own tiles as they were", async () => {
    seedClassicHome();
    render(<RigApp client={new DemoClient()} />);
    expect((await readout()).getByRole("img", { name: /^Health score \d+ of 100$/ })).toBeTruthy();
    for (const name of ["Health", "Storage", "Temperatures"]) expect(await screen.findByRole("heading", { name })).toBeTruthy();
    // A saved 3D PC keeps its own temperatures.
    expect(screen.getByRole("group", { name: "Temperatures" })).toBeTruthy();
  });
});

describe("Home's figures", () => {
  const root = postcss.parse(readFileSync(join(__dirname, "../src/styles/pages/home.css"), "utf8"));
  const parts = postcss.parse(readFileSync(join(__dirname, "../src/styles/pages/partbypart.css"), "utf8"));
  const font = (sheet: postcss.Root, selector: string) => {
    let out = "";
    sheet.walkRules((r) => { if (r.selector === selector) r.walkDecls(/^font(-family)?$/, (d) => { out += d.value; }); });
    return out;
  };

  it("sets the score, the readings and the open count in Inter, not the mono face", () => {
    for (const sel of [".f-score b", ".f-score span", ".f-fig b", ".f-count"]) expect(font(root, sel)).toMatch(/var\(--(font|t-label)\)/);
    expect(font(parts, ".pbp-now b")).toMatch(/var\(--font\)/);
  });

  it("never sets a sentence or a label in it", () => {
    for (const sel of [".f-verdict", ".f-greet", ".f-check", ".f-gauge > span"]) expect(font(root, sel)).not.toMatch(/--mono/);
    // "usual 71–78°" is words around figures, and a unit is a label: both stay in the text face.
    expect(font(parts, ".pbp-week > span:not(.pbp-track)")).not.toMatch(/--mono/);
    expect(font(parts, ".pbp-now b small")).toMatch(/var\(--font\)/);
  });
});
