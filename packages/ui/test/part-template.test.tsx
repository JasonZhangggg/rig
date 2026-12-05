// Every part's page is built the same way: what it is and its one verdict, three figures, then tabs near the top. The
// 3D view is only there where it shows something words can't, and the wheel over it scrolls the page.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { useWheelScrollsPage } = await import("../src/components/Stage");

async function openPart(name: RegExp, client = new DemoClient()) {
  location.hash = "pc";
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  fireEvent.click(await screen.findByRole("button", { name }, { timeout: 10000 }));
  return client;
}

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

describe("The wheel over a 3D view", () => {
  /** A 3D view whose canvas zooms on the wheel, the way OrbitControls does: it says so by taking the event. */
  function View({ onZoom }: { onZoom: () => void }) {
    const ref = useRef<HTMLElement>(null);
    useWheelScrollsPage(ref);
    return <section ref={ref} aria-label="3D view"><canvas data-testid="canvas" ref={(c) => { c?.addEventListener("wheel", (e) => { e.preventDefault(); onZoom(); }); }} /></section>;
  }

  it("scrolls the page, and zooms only once the person is working the model or holds Ctrl", () => {
    const zoom = vi.fn();
    render(<View onZoom={zoom} />);
    const canvas = screen.getByTestId("canvas");
    const wheel = (init: WheelEventInit = {}) => { const e = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 100, ...init }); canvas.dispatchEvent(e); return e; };
    // Passing over it on the way down the page: the page scrolls, the view doesn't zoom.
    expect(wheel().defaultPrevented).toBe(false);
    expect(zoom).not.toHaveBeenCalled();
    // Ctrl (and a trackpad pinch, which arrives as Ctrl) zooms.
    wheel({ ctrlKey: true });
    expect(zoom).toHaveBeenCalledTimes(1);
    // After a click or drag in it, the wheel zooms until the pointer leaves it.
    fireEvent.pointerDown(canvas);
    wheel();
    expect(zoom).toHaveBeenCalledTimes(2);
    fireEvent.pointerLeave(screen.getByRole("region", { name: "3D view" }));
    expect(wheel().defaultPrevented).toBe(false);
    expect(zoom).toHaveBeenCalledTimes(2);
  });
});

describe("Storage", () => {
  it("lists the drives with no 3D view, and what's safe to clear as one total and the top three", async () => {
    await openPart(/Storage/);
    expect(screen.queryByRole("region", { name: "3D view" })).toBeNull();
    expect(screen.getByText("2.6 TB free of 5.6 TB · both drives healthy")).toBeTruthy();
    const drives = within(screen.getByRole("list", { name: "Drives" }));
    expect(drives.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Samsung SSD 990 PRO 2TB", "ST4000DM004-2U9104"]);
    // The drive's temperature isn't a figure on the page: it waits in the drive's Details.
    expect(screen.queryByText(/39°C/)).toBeNull();
    const section = within((await screen.findByRole("heading", { name: "Free up space" })).closest("section")!);
    // The total is a sentence with its figure set as a number.
    expect(await section.findByText((_, el) => el?.classList.contains("fs-big") === true && el.textContent === "You could free about 38 GB")).toBeTruthy();
    expect(section.getAllByRole("listitem").map((li) => li.querySelector(".row-title")?.textContent)).toEqual(["Previous version of Windows", "Temporary files", "Windows Update files"]);
    fireEvent.click(section.getByRole("button", { name: "Show all 7" }));
    expect(within(section.getByRole("list", { name: "Safe to clear" })).getAllByRole("listitem")).toHaveLength(7);
    // What to look at first stays folded, as one line with its total.
    const more = section.getByRole("button", { name: "3 more to look at, 321 GB" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    expect(section.getByRole("list", { name: "Look first" })).toBeTruthy();
  });

  it("keeps the manual and upgrade as tabs in the head, and drops the Specs tab whose rows the drives already show", async () => {
    await openPart(/Storage/);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Drives", "Manual", "Upgrade"]);
  });
});

describe("The graphics card", () => {
  it("leads with Home's finding and its next step, then a sentence with its readings, then its tabs, before any 3D view", async () => {
    await openPart(/^Graphics card/);
    const lede = await waitFor(() => { const l = document.querySelector(".part-lede .lede"); expect(l?.textContent).toMatch(/hottest this week/); return l!; });
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(tabs).toEqual(["Ports", "Heat", "Specs", "Manual"]);
    // One sentence carries the reading now, the load and the week's hottest; the limit is a quiet fact beside it.
    expect(lede.textContent).toMatch(/^\d+°C now, (mostly resting|light work|busy|working flat out) at \d+% load\. Its hottest this week was 90°C, /);
    expect(within(document.querySelector<HTMLElement>(".part-lede .facts")!).getByText("Slows itself down at")).toBeTruthy();
    // The tabs come before the 3D view in the page, so they're in reach without scrolling past it.
    const tablist = screen.getByRole("tablist");
    const view = screen.getByRole("region", { name: "3D view" });
    expect(tablist.compareDocumentPosition(view) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Highest today")).toBeNull();
  });

  it("shows the 3D card only on Ports, and keeps the driver on Specs", async () => {
    await openPart(/^Graphics card/);
    fireEvent.click(screen.getByRole("tab", { name: "Specs" }));
    expect(screen.queryByRole("region", { name: "3D view" })).toBeNull();
    expect(screen.getByText("NVIDIA 565.90")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ask if there's a newer one" })).toBeTruthy();
    expect(screen.getByText("Rig never installs drivers or BIOS updates by itself.")).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Drivers" })).toBeNull();
  });
});

describe("The processor", () => {
  it("says its room in one line and reads temperature, load and fan once each", async () => {
    await openPart(/^Processor and cooler/);
    expect(screen.getByText(/^\d+° to spare (at its hottest|now)$/)).toBeTruthy();
    // The temperature and load in the sentence, the fan once, among the facts.
    expect(document.querySelector(".part-lede .lede")!.textContent).toMatch(/^\d+°C now, .+ at \d+% load\./);
    expect([...document.querySelectorAll(".part-lede .fact dt")].map((l) => l.textContent)).toEqual(["Slows itself down at", "Fan", "Clock"]);
    expect(screen.getAllByText(/ rpm$/)).toHaveLength(1);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Heat", "Specs", "Manual"]);
    expect(screen.queryByText(/3D shape from its size/)).toBeNull();
  });
});

describe("The motherboard", () => {
  it("says its temperature once, as a figure, with the BIOS it runs as the line under its name", async () => {
    await openPart(/^Motherboard/);
    const reading = document.querySelector(".part-lede .lede .n")!.textContent!;
    expect(reading).toMatch(/^\d+°C$/);
    expect(document.querySelector(".part-head")!.textContent).not.toContain(reading);
    expect(screen.getByText(/^BIOS /)).toBeTruthy();
  });
});

describe("Fans", () => {
  it("shows one figure per fan and no lone Fan figure above them that repeats one", async () => {
    await openPart(/^Cooling/);
    const fans = await screen.findByRole("list", { name: "Fans" });
    const figures = within(fans).getAllByText(/ rpm$/).map((e) => e.textContent!);
    expect(figures.length).toBeGreaterThan(1);
    expect(screen.queryByText(/^Fan$/)).toBeNull();
    for (const rpm of figures) expect(screen.getAllByText(rpm)).toHaveLength(figures.filter((f) => f === rpm).length);
  });
});

describe("Back from a part", () => {
  it("goes back to the parts list with the keyboard on that part's row", async () => {
    await openPart(/^Memory/);
    fireEvent.click(screen.getByRole("button", { name: "All parts" }));
    const row = await screen.findByRole("button", { name: /^Memory/ });
    expect(document.activeElement).toBe(row);
  });
});
