// A pass over My PC and its part pages: what someone sees there stays calm, in place, and says each thing once.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss, { type Rule } from "postcss";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

// Picking a part selects it, as the 3D view would; the view reports what it picked, as the real one does.
const picks: (string | null)[] = [];
vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? (id: string | null) => { picks.push(id); onSelect(id); } : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { N } = await import("../src/components/Lede");
const { RigApp } = await import("../src/App");
const { getStage } = await import("../src/components/Stage");

const styles = join(__dirname, "../src/styles");
/** What a stylesheet's last plain rule for a selector sets a property to, as the page would apply it. */
function ruled(file: string, selector: string, prop: string) {
  let v: string | undefined;
  postcss.parse(readFileSync(join(styles, file), "utf8")).walkDecls(prop, (d) => {
    const rule = d.parent as Rule;
    if (rule.type === "rule" && rule.parent?.type === "root" && rule.selectors.includes(selector)) v = d.value;
  });
  return v;
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; picks.length = 0; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("A live number in a sentence", () => {
  it("stays still while it wavers, and flashes once when it moves enough to notice", () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const { container, rerender } = render(<p><N tick={56} step={3}>56°C</N></p>);
    const flashes = () => container.querySelectorAll(".live-tick");
    // Opening the page doesn't flash it: the sentence comes in as a whole.
    expect(flashes()).toHaveLength(0);
    // A degree either way, reading after reading, is just the sensor wavering.
    for (const t of [57, 56, 55, 57]) { now += 1000; rerender(<p><N tick={t} step={3}>{`${t}°C`}</N></p>); }
    expect(flashes()).toHaveLength(0);
    // Three degrees from where it was is a change worth seeing.
    now += 1000;
    rerender(<p><N tick={60} step={3}>60°C</N></p>);
    expect(flashes()).toHaveLength(1);
    const first = flashes()[0];
    expect(first.textContent).toBe("60°C");
    // Another big move right after doesn't flash again: at most once in a few seconds.
    now += 1000;
    rerender(<p><N tick={64} step={3}>64°C</N></p>);
    expect(flashes()[0]).toBe(first);
    expect(first.textContent).toBe("64°C");
    // Later, another big move does.
    now += 6000;
    rerender(<p><N tick={70} step={3}>70°C</N></p>);
    expect(flashes()[0]).not.toBe(first);
  });

  it("flashes when its color changes, as when the part starts to need a look", () => {
    const { container, rerender } = render(<p><N tick={86} step={3}>86°C</N></p>);
    rerender(<p><N tick={87} step={3} tone="look">87°C</N></p>);
    expect(container.querySelectorAll(".live-tick")).toHaveLength(1);
    expect(container.querySelector("b.n")!.className).toContain("n-look");
  });
});

describe("A part's address this PC doesn't have", () => {
  it("opens the parts list in its place, with the whole PC in 3D, and Back doesn't return to it", async () => {
    // A desktop has no battery: a link from a laptop's battery page lands here.
    location.hash = "pc/battery";
    const steps = history.length;
    render(<RigApp client={new DemoClient()} />);
    await screen.findByRole("list", { name: "Parts" }, { timeout: 10000 });
    await act(async () => {});
    expect(location.hash).toBe("#pc");
    expect(history.length).toBe(steps);
    // The 3D view is told to show the whole PC, not whatever part it showed alone before. Its code arrives after the
    // page, and it shows what it was last asked.
    await act(() => getStage().ready);
    expect(picks.at(-1) ?? null).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Atlas");
  });
});

describe("The exploded view", () => {
  it("moves the finding's card off the model, over the parts list, so it doesn't cover the power supply", () => {
    expect(ruled("pages/pc.css", ".stage-card.is-exploded .f-issue", "visibility")).toBe("hidden");
    expect(ruled("pages/pc.css", ".pc-view:has(.stage-card.is-exploded) .parts-lead", "display")).toBe("flex");
  });
});

describe("A toast on My PC", () => {
  it("sits above the 3D view's Exploded view and Reset view buttons, not on them", () => {
    // The buttons sit 16 px up from the view's foot and are 44 px tall, so the toast clears them from 84 px up.
    expect(ruled("pages/pc.css", "body:has(.pc-view .stage-tools) .toast", "bottom")).toMatch(/^max\(84px/);
  });
});

describe("Customize", () => {
  it("opens its panel from under its own button, not out over the 3D view", async () => {
    location.hash = "pc";
    render(<RigApp client={new DemoClient()} />);
    const button = await screen.findByRole("button", { name: "Customize" }, { timeout: 10000 });
    fireEvent.click(button);
    const panel = screen.getByRole("dialog", { name: "Customize" });
    expect(screen.getByRole("region", { name: "3D view" }).contains(panel)).toBe(false);
    // It hangs from the button's corner: the two share a box, which the CSS places at the tab row's right end.
    expect(panel.parentElement).toBe(button.parentElement);
    expect(ruled("pages/pc.css", ".pc-customize > .customize", "right")).toBe("0");
  });
});

describe("Memory's page", () => {
  it("says how much is in use and how many slots are filled once each, not again in its table", async () => {
    location.hash = "pc";
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Memory/ }, { timeout: 10000 }));
    // Its cards say what the kit is; how much is in use and how many slots are filled are over them already.
    await screen.findByRole("list", { name: "Memory slots" }, { timeout: 10000 });
    const cards = within(document.querySelector<HTMLElement>(".ps-grid")!);
    expect(cards.getByText("Total")).toBeTruthy();
    expect(cards.queryByText("In use")).toBeNull();
    expect(cards.queryByText("Slots used")).toBeNull();
    // What's in use is the page's first figure, and the line under the name says the slots.
    expect(document.querySelector(".lv-figs")!.textContent).toMatch(/^In use[\d.]+GBof 32 GB/);
    expect(screen.getByText("2 of 4 slots filled")).toBeTruthy();
  });
});

describe("The battery's page", () => {
  async function openBattery(pc: string) {
    localStorage.setItem("rig.pc", pc);
    location.hash = "pc";
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Wh battery/ }, { timeout: 10000 }));
    return screen.findByRole("heading", { level: 1, name: /Wh battery/ });
  }
  const fill = (bar: Element) => 100 + parseFloat(/translateX\((-?[\d.]+)%\)/.exec(bar.querySelector<HTMLElement>(".mem-bar-track > i")!.style.transform)![1]);

  it("draws the charge as a bar under its figures, with what's left beside it", async () => {
    await openBattery("demo-pebble");
    const level = Number(/^Charge left(\d+)%/.exec(document.querySelector(".lv-figs")!.textContent!)![1]);
    const bar = document.querySelector(".lv-figs .batt-bar")!;
    expect(fill(bar)).toBe(level);
    expect(bar.querySelector(".mem-bar-said")!.textContent).toMatch(/^\d+ Wh left$/);
    // The figure says the charge, so the bar isn't read out again.
    expect(bar.getAttribute("aria-hidden")).toBe("true");
    // It charges to full, so no tick marks where charging stops.
    expect(bar.querySelector(".batt-stop")).toBeNull();
  });

  it("marks where charging stops when it stops short of full", async () => {
    await openBattery("demo-comet");
    const stop = document.querySelector<HTMLElement>(".lv-figs .batt-bar .batt-stop")!;
    expect(stop.style.left).toBe("80%");
  });

  it("says the size when new as exactly as the share is worked out from", async () => {
    const { BatteryHealth } = await import("../src/pages/battery/Battery");
    const part = { type: "Battery", name: "75 Wh battery", modelSource: "generic" as const, specs: [["Capacity now", "66.8 Wh of 74.6 Wh (90%)"]] as [string, string][], manual: [] };
    render(<BatteryHealth part={part} />);
    expect(screen.getByRole("region", { name: "Battery health" }).textContent).toBe("Holds 66.8 Wh of 74.6 Wh, 90% of new.");
  });

  it("shows on Specs how much a full charge holds against new, as a bar over its rows", async () => {
    await openBattery("demo-pebble");
    fireEvent.click(screen.getByRole("tab", { name: "Specs" }));
    const holds = screen.getByText("full now").closest("section")!;
    expect(holds.textContent).toMatch(/66\.8 Wh full now.*Wh new/);
    // The bar says the capacity, so no row says it again.
    expect(holds.textContent!.match(/66\.8/g)).toHaveLength(1);
    expect(screen.queryByText("Capacity now")).toBeNull();
    expect(screen.getByText(/^(Cycles|Charge cycles)$/)).toBeTruthy();
  });

  it("says how worn the battery is on Battery life too, where people look for it", async () => {
    await openBattery("demo-comet");
    expect(screen.getByRole("tab", { name: "Battery life" }).getAttribute("aria-selected")).toBe("true");
    const panel = screen.getByRole("tabpanel");
    within(panel).getByText((_, el) => el?.classList.contains("batt-wear") === true && el.textContent === "Battery health: a full charge holds 68.9 Wh of 73 Wh, 94% of new.");
    // One line, not the Specs tab's bar again.
    expect(within(panel).queryByRole("region", { name: "Battery health" })).toBeNull();
  });
});

describe("The row of tabs", () => {
  it("has Find, Copy all and Save picture at its right end, and nothing between the name's line and the tabs", async () => {
    location.hash = "pc/cpu";
    render(<RigApp client={new DemoClient()} />);
    await screen.findByRole("heading", { level: 1, name: /Ryzen/ }, { timeout: 10000 });
    const row = screen.getByRole("tablist").closest<HTMLElement>(".part-row")!;
    expect(row.previousElementSibling!.classList.contains("part-head")).toBe(true);
    expect(await within(row).findByRole("combobox", { name: /^Find any of \d+ values$/ })).toBeTruthy();
    for (const name of ["Copy all", "Save picture"]) expect(within(row).getByRole("button", { name })).toBeTruthy();
    // The heat of the week is on Sensors, over the readings.
    fireEvent.click(screen.getByRole("tab", { name: "Sensors" }));
    const heat = await screen.findByRole("region", { name: "Temperature" }), table = screen.getByRole("region", { name: "Sensors" });
    expect(heat.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(row).getByRole("searchbox", { name: "Find a sensor" })).toBeTruthy();
  });
});

describe("Renaming the PC", () => {
  it("can be pressed: Customize sits above the tab row, which is drawn after it", () => {
    // The tab row is positioned and comes after Customize (order: 1), so without a z-index it covers the button.
    expect(ruled("pages/pc.css", ".pc-head.page-head.has-tabs > .pc-views", "order")).toBe("1");
    expect(Number(ruled("pages/pc.css", ".pc-head > .pc-customize", "z-index"))).toBeGreaterThan(0);
  });

  it("renames it from the pencil beside its name: Enter saves, Escape puts the name back", async () => {
    location.hash = "pc";
    const client = new DemoClient();
    const rename = vi.spyOn(client, "rename");
    render(<RigApp client={client} />);
    fireEvent.click(await screen.findByRole("button", { name: "Rename Atlas" }, { timeout: 10000 }));
    const field = screen.getByRole("textbox", { name: "Name of this PC" });
    fireEvent.change(field, { target: { value: "Nope" } });
    fireEvent.keyDown(field, { key: "Escape" });
    fireEvent.blur(field);
    expect(rename).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1, name: "Atlas" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Rename Atlas" }));
    const again = screen.getByRole("textbox", { name: "Name of this PC" });
    fireEvent.change(again, { target: { value: "Desk rig" } });
    fireEvent.keyDown(again, { key: "Enter" });
    fireEvent.blur(again);
    expect(rename).toHaveBeenCalledWith(expect.any(String), { name: "Desk rig" });
  });
});

describe("The rename pencil", () => {
  it("is a square button whose padding can't squeeze the pencil", () => {
    expect(ruled("pages/pc.css", ".pc-title > .btn.pc-rename", "padding")).toBe("0");
    expect(ruled("pages/pc.css", ".pc-rename svg", "width")).toBe("18px");
  });
});
