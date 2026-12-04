// Home's readout: the score with its tick bar, the verdict in words with the Slow or loud? check, and the live figures,
// each a way into its part. It leads every Home, a new one or a saved one, and its figures, never its words, are set in
// the mono face.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { DemoClient } from "@rig/core/demo";
import type { PC } from "@rig/core";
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

  it("leads with the verdict, then the score with what holds it down and the check apart from it, and shows each temperature once, under the 3D PC", async () => {
    render(<RigApp client={new DemoClient()} />);
    const r = await readout();
    const score = r.getByRole("img", { name: /^Health score \d+ of 100$/ });
    expect(score.textContent).toMatch(/^\d+$/);
    // The score says what it is and why it isn't 100, in words beside it.
    expect(r.getByText(/^Health \d+ of 100$/)).toBeTruthy();
    expect(r.getByText("Below full marks: Startup and speed. Every other check passed.")).toBeTruthy();
    // Something needs a look but the score is fine: the ring is plain, neither the all-clear green nor the orange of a low score.
    expect(score.dataset.level).toBe("fine");
    // One sentence in two tones: how the PC is doing, then the one thing to look at.
    // The name over it, huge, then one short line: what the thing is waits on the 3D PC's card and in the list.
    expect(r.getByText("Atlas", { selector: ".f-name" })).toBeTruthy();
    expect(r.getByText("Running well.").parentElement!.textContent).toBe("Running well. One thing needs a look.");
    // The check is a button of its own, not part of the score.
    const check = r.getByRole("button", { name: "Slow or loud? Check now" });
    expect(check.contains(score)).toBe(false);
    expect(score.parentElement!.contains(check)).toBe(false);
    // Temperatures now has each live temperature, so the readout doesn't say them again.
    expect(r.queryByRole("group", { name: "Readings" })).toBeNull();
    const now = within(screen.getByRole("region", { name: "Temperatures now" })).getAllByRole("button");
    expect(now.map((b) => b.textContent!.replace(/\d+°$/, ""))).toEqual(["Processor", "Graphics card", "Motherboard", "Storage"]);
    for (const b of now) expect(b.textContent).toMatch(/\d+°$/);
    expect(screen.queryByRole("list", { name: "Parts" })).toBeNull();
  });

  it("turns the ring green only when nothing needs a look, and orange only when the score is low", async () => {
    class Clear extends DemoClient {
      override watch(id: string, cb: (pc: PC) => void) { return super.watch(id, (pc) => cb({ ...pc, alerts: [], issues: [], cleanedAt: undefined })); }
    }
    render(<RigApp client={new Clear()} />);
    const r = await readout();
    expect(await r.findByText("Nothing needs a look.")).toBeTruthy();
    expect(r.getByRole("img", { name: /^Health score/ }).dataset.level).toBe("good");
    cleanup();
    class Low extends DemoClient {
      override watch(id: string, cb: (pc: PC) => void) { return super.watch(id, (pc) => cb({ ...pc, health: 58 })); }
    }
    render(<RigApp client={new Low()} />);
    const low = await readout();
    expect(await low.findByText("Not at its best.")).toBeTruthy();
    expect(low.getByRole("img", { name: /^Health score 58 of 100$/ }).dataset.level).toBe("look");
  });

  it("opens a figure's part in My PC, and space used on the drives", async () => {
    seedHomeWithoutThe3DPC();
    render(<RigApp client={new DemoClient()} />);
    const figures = within((await readout()).getByRole("group", { name: "Readings" })).getAllByRole("button").map((b) => b.textContent!.replace(/\d+[°%]$/, ""));
    expect(figures).toEqual(["Processor ", "Graphics card ", "Motherboard ", "Storage ", "Space used "]);
    fireEvent.click(within((await readout()).getByRole("group", { name: "Readings" })).getByRole("button", { name: /^Processor \d+°$/ }));
    expect(await screen.findByRole("button", { name: "Reset view" })).toBeTruthy();
    expect(location.hash).toBe("#pc/cpu");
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
    for (const name of ["Health", "Storage", "Temperatures this week"]) expect(await screen.findByRole("heading", { name })).toBeTruthy();
    // A saved 3D PC carries no figures: its part by part tile has them, so the readout doesn't say them again.
    const hero = screen.getByRole("link", { name: "Open 3D view" }).closest("section")!;
    expect(within(hero).queryAllByText(/^\d+°$/)).toHaveLength(0);
    expect((await readout()).queryByRole("group", { name: "Readings" })).toBeNull();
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
    for (const sel of [".f-score b", ".f-score-says b", ".f-fig b", ".f-count"]) expect(font(root, sel)).toMatch(/var\(--(font|t-label)\)/);
    expect(font(parts, ".pbp-now b")).toMatch(/var\(--font\)/);
  });

  it("never sets a sentence or a label in it", () => {
    for (const sel of [".f-verdict", ".f-greet", ".f-check", ".f-gauge > span"]) expect(font(root, sel)).not.toMatch(/--mono/);
    // "usual 71–78°" is words around figures, and a unit is a label: both stay in the text face.
    expect(font(parts, ".pbp-week > span:not(.pbp-track)")).not.toMatch(/--mono/);
    expect(font(parts, ".pbp-now b small")).toMatch(/var\(--font\)/);
  });
});
