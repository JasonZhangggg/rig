// Every part's page is built the same way: what it is and its one verdict, three figures, then tabs near the top. The
// 3D view is only there where it shows something words can't, and the wheel over it scrolls the page.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { PC } from "@rig/core";
import { AtTheLimit } from "./atTheLimit";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { StageTools, useWheelScrollsPage } = await import("../src/components/Stage");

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
    // A click is how a part is picked, so the wheel after it still scrolls the page.
    const point = (type: string, x: number) => fireEvent(canvas, new MouseEvent(type, { bubbles: true, clientX: x, clientY: 100 }));
    point("pointerdown", 100); point("pointermove", 102); point("pointerup", 102);
    expect(wheel().defaultPrevented).toBe(false);
    expect(zoom).toHaveBeenCalledTimes(1);
    // While it's dragged, and for a second after, the wheel zooms; then the page has it back, wherever the pointer is.
    const now = vi.spyOn(performance, "now").mockReturnValue(10_000);
    point("pointerdown", 100); point("pointermove", 160);
    wheel();
    expect(zoom).toHaveBeenCalledTimes(2);
    point("pointerup", 160);
    now.mockReturnValue(10_900);
    wheel();
    expect(zoom).toHaveBeenCalledTimes(3);
    now.mockReturnValue(11_001);
    expect(wheel().defaultPrevented).toBe(false);
    expect(zoom).toHaveBeenCalledTimes(3);
    now.mockRestore();
  });

  it("has buttons to come closer and go further back, which zoom as Ctrl and the wheel do", () => {
    const zoom = vi.fn();
    function Card() {
      const ref = useRef<HTMLElement>(null);
      useWheelScrollsPage(ref);
      return <section ref={ref}><canvas ref={(c) => { c?.addEventListener("wheel", (e) => zoom(e.deltaY < 0 ? "in" : "out")); }} /><StageTools el={ref} onReset={() => zoom("reset")} /></section>;
    }
    render(<Card />);
    for (const name of ["Zoom in", "Zoom out", "Reset view"]) fireEvent.click(screen.getByRole("button", { name }));
    expect(zoom.mock.calls.flat()).toEqual(["in", "out", "reset"]);
  });
});

describe("The 3D view beside a list", () => {
  // Opening a row halfway down the page took the view from 529 px to 420, and it stayed that small back at the top.
  it("keeps its height when something beside it opens while the page is scrolled", async () => {
    const styles = window.getComputedStyle;
    const beside = vi.spyOn(window, "getComputedStyle").mockImplementation((el, p) => {
      const s = styles.call(window, el, p);
      return new Proxy(s, { get: (t, k) => (k === "getPropertyValue" ? (n: string) => (n === "--beside" ? "1" : t.getPropertyValue(n)) : Reflect.get(t, k, t)) });
    });
    const told: ResizeObserverCallback[] = [];
    vi.stubGlobal("ResizeObserver", class { constructor(f: ResizeObserverCallback) { told.push(f); } observe() {} unobserve() {} disconnect() {} });
    // The split scrolls away with the page; the view sticks 28 px from the top.
    let y = 0;
    const box = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const top = this.classList.contains("part-stage") ? Math.max(28, 243 - y) : 243 - y;
      return { top, left: 0, width: 900, height: 500, right: 900, bottom: top + 500, x: 0, y: top, toJSON: () => ({}) };
    });
    try {
      await openPart(/^Motherboard/);
      fireEvent.click(screen.getByRole("tab", { name: "Slots" }));
      const view = screen.getByRole("region", { name: "3D view" });
      const before = view.style.height;
      expect(parseInt(before)).toBeGreaterThan(420);
      y = 380;
      Object.defineProperty(window, "scrollY", { configurable: true, value: y });
      act(() => told.forEach((f) => f([], {} as ResizeObserver)));
      expect(view.style.height).toBe(before);
    } finally { beside.mockRestore(); box.mockRestore(); vi.unstubAllGlobals(); Object.defineProperty(window, "scrollY", { configurable: true, value: 0 }); }
  });
});

describe("Storage", () => {
  it("shows the drives with the ways to make room under them, and all of the picked one beside", async () => {
    await openPart(/Storage/);
    await screen.findByRole("list", { name: "Drives" });
    expect(screen.getByRole("heading", { level: 2, name: "Health record" })).toBeTruthy();
    expect(screen.getByText("2.6 TB free of 5.5 TB, both drives healthy")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Ways to make room" })).getAllByRole("button").map((b) => b.querySelector("b")!.textContent)).toEqual(["Clear leftovers", "Move things to D:", "Find big files"]);
    expect(document.querySelector(".part-split")).toBeNull();
  });

  it("keeps the manual and upgrade as tabs, and drops the Specs tab whose rows the drives already show", async () => {
    await openPart(/Storage/);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Drives", "Sensors", "Manual", "Upgrade"]);
  });
});

describe("The graphics card", () => {
  it("leads with Home's finding and its next step, then a sentence with its readings, then its tabs, before any 3D view", async () => {
    await openPart(/^Graphics card/, new AtTheLimit());
    const lede = await waitFor(() => { const l = document.querySelector(".part-lede .lede"); expect(l?.textContent).toMatch(/hottest this week/); return l!; });
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(tabs).toEqual(["Specs", "Sensors", "Ports", "Driver", "Manual"]);
    // One sentence carries the reading now, the load and the week's hottest; the bar under it marks the limit.
    expect(lede.textContent).toMatch(/^\d+°C now, (mostly resting|light work|busy|working flat out) at \d+% load\. Its hottest this week was 90°C, /);
    // Past its limit is said in words, not only by the figure's color.
    expect(lede.textContent).toMatch(/, past the 90°C it's made to run up to\.$/);
    // No block of facts beside it repeating the limit, and no idle clock.
    expect(document.querySelectorAll(".part-lede .fact").length).toBe(0);
    // The small heat line names its cool end and the limit, and where it usually sits; the week's hottest is past the
    // limit, too close to its name to get one of its own.
    const names = [...document.querySelectorAll(".part-hl-ends > span")].map((n) => n.textContent);
    expect(names).toEqual([expect.stringMatching(/^\d+°C$/), "90°C limit", "in games", "at rest"]);
    // The tabs come before the 3D view in the page, so they're in reach without scrolling past it.
    const tablist = screen.getByRole("tablist");
    expect(screen.queryByRole("region", { name: "3D view" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Ports" }));
    const view = screen.getByRole("region", { name: "3D view" });
    expect(tablist.compareDocumentPosition(view) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Highest today")).toBeNull();
  });

  it("keeps every version of the driver on Driver, and the one in use on Specs", async () => {
    await openPart(/^Graphics card/);
    fireEvent.click(screen.getByRole("tab", { name: "Specs" }));
    expect(within(screen.getByRole("heading", { name: "Driver" }).closest("section")!).getByText("565.90")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Driver" }));
    expect(screen.queryByRole("region", { name: "3D view" })).toBeNull();
    expect(screen.getByText("565.90", { selector: ".drv-num" })).toBeTruthy();
    expect(screen.getByText("Installed and in use")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ask if there's a newer one" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "How to update it" }));
    expect(screen.getByText(/^Rig doesn't look for newer drivers or install them itself\./)).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Drivers" })).toBeNull();
  });
});

describe("The processor", () => {
  it("says its room in one line and reads temperature, load and fan once each", async () => {
    await openPart(/^Processor and cooler/);
    expect(screen.getByText(/^\d+° to spare (at its hottest|now)$/)).toBeTruthy();
    // The temperature, load and speed in one sentence, with no block of facts beside it. Atlas's board numbers its fans
    // ("Fan #1"), and a number doesn't say which is the processor's, so the sentence gives it no fan.
    expect(document.querySelector(".part-lede .lede")!.textContent).toMatch(/^\d+°C now, .+ at \d+% load, running at [\d.]+ GHz\./);
    expect(document.querySelector(".part-lede .lede")!.textContent).not.toMatch(/its fan/);
    expect(document.querySelectorAll(".part-lede .fact").length).toBe(0);
    expect(screen.queryAllByText(/ rpm$/)).toHaveLength(0);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Specs", "Sensors", "Manual"]);
    // It opens on its cores as they sit, with its facts in cards after them and no 3D view to look past.
    expect(screen.queryByRole("region", { name: "3D view" })).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Cores and caches" }).closest("section")!.textContent).toMatch(/^Cores and caches8 cores, 16 threads/);
  });
});

describe("The motherboard", () => {
  it("says its temperature once, beside the BIOS it runs under its name, so the slots come up sooner", async () => {
    await openPart(/^Motherboard/);
    expect(document.querySelector(".part-lede")).toBeNull();
    expect(screen.getByText(/^BIOS .+, \d+°C$/)).toBeTruthy();
    expect(screen.queryByText("Highest today")).toBeNull();
  });
});

describe("Fans", () => {
  it("shows one figure per fan and no lone Fan figure above them that repeats one", async () => {
    await openPart(/^Cooling/);
    const fans = await screen.findByRole("list", { name: "Fans" });
    const lines = within(fans).getAllByRole("listitem");
    expect(lines.length).toBeGreaterThan(1);
    // Each fan says its own speed once, on its own line.
    for (const li of lines) expect(li.textContent!.match(/[\d,]+ rpm|Stopped/g)).toHaveLength(1);
    expect(screen.queryByText(/^Fan$/)).toBeNull();
  });
});

describe("Memory", () => {
  // It read "52.4 GB of 32 GB in use" (Windows' virtual memory, not the PC's own), beside a white box with its speed.
  it("says how much of its memory is in use in one sentence, with no block of facts beside it", async () => {
    await openPart(/^Memory/);
    const lede = await waitFor(() => { const l = document.querySelector(".part-lede .lede"); expect(l).toBeTruthy(); return l!; });
    const [, used, total, pct] = /^([\d.]+) GB of (\d+) GB in use, about (\d+)%\.$/.exec(lede.textContent!)!;
    expect(Number(used)).toBeLessThanOrEqual(Number(total));
    expect(Math.abs((Number(used) / Number(total)) * 100 - Number(pct))).toBeLessThan(2);
    expect(document.querySelectorAll(".part-lede .fact").length).toBe(0);
    // Its speed stays in its timings, under the slots it fills.
    expect(screen.getByRole("row", { name: /^Speed, MT\/s 6000/ })).toBeTruthy();
  });

  /** Memory with these rows in its table and, when `full`, Rig's memory-nearly-full finding up. */
  class Mem extends DemoClient {
    constructor(private rows: [string, string][], private full = false) { super(); }
    override watch(id: string, cb: (pc: PC) => void) {
      return super.watch(id, (pc) => {
        const ram = pc.parts!.ram;
        const issues = this.full ? [...(pc.issues ?? []), { id: "mem-full", severity: "warn" as const, part: "ram", title: "Memory has been nearly full for half an hour", body: "", action: "Ask what's using it", go: "chat" as const }] : pc.issues;
        cb({ ...pc, issues, parts: { ...pc.parts, ram: { ...ram, specs: [...ram.specs.filter(([k]) => k !== "In use" && k !== "Total"), ...this.rows] } } });
      });
    }
  }
  const bar = () => document.querySelector<HTMLElement>(".part-lede .mem-bar");

  it("draws what's in use as a bar along all of it, read as used over total", async () => {
    await openPart(/^Memory/, new Mem([["Total", "32 GB"], ["In use", "10.3 GB"]]));
    await waitFor(() => expect(bar()).toBeTruthy());
    expect(bar()!.textContent).toBe("10.3 / 32 GB");
    expect(bar()!.querySelector("b")!.textContent).toBe("10.3");
    // The fill shows 32% of the track: the whole track, slid left by the 68% that's free.
    expect(100 + parseFloat(/translateX\((-?[\d.]+)%\)/.exec(bar()!.querySelector<HTMLElement>(".mem-bar-track > i")!.style.transform)![1])).toBeCloseTo(32.2, 0);
    // The sentence above says the same numbers, so a screen reader hears them there, once.
    expect(bar()!.getAttribute("aria-hidden")).toBe("true");
    expect(bar()!.classList.contains("is-look")).toBe(false);
  });

  it("turns the bar amber only while memory has been nearly full", async () => {
    await openPart(/^Memory/, new Mem([["Total", "32 GB"], ["In use", "30.1 GB"]], true));
    await waitFor(() => expect(bar()).toBeTruthy());
    expect(bar()!.textContent).toBe("30.1 / 32 GB");
    expect(bar()!.classList.contains("is-look")).toBe(true);
  });

  it("draws no bar when Rig can't read how much is in use", async () => {
    await openPart(/^Memory/, new Mem([["Total", "32 GB"]]));
    await screen.findByRole("heading", { level: 1, name: /GB/ });
    expect(bar()).toBeNull();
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

describe("My PC's parts list", () => {
  it("marks the part that needs a look on its row, in words, with the finding and its next step over the list", async () => {
    location.hash = "pc";
    render(<RigApp client={new DemoClient()} />);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const gpu = await screen.findByRole("button", { name: /^Graphics card/ }, { timeout: 10000 });
    expect(within(gpu).getByText("Needs a look")).toBeTruthy();
    expect(gpu.textContent).toContain("Graphics card runs hotter than it used to");
    expect(within(screen.getByRole("button", { name: /^Motherboard/ })).queryByText("Needs a look")).toBeNull();
    // A phone has no pin or card on the 3D view, so the first finding and its button sit over the list.
    const lead = document.querySelector<HTMLElement>(".parts-lead")!;
    expect(lead.textContent).toMatch(/^Windows crashed/);
    expect(within(lead).getByRole("button", { name: "See what to do" })).toBeTruthy();
  });

  it("puts the tabs before Customize for the keyboard", async () => {
    location.hash = "pc";
    render(<RigApp client={new DemoClient()} />);
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const customize = await screen.findByRole("button", { name: "Customize" }, { timeout: 10000 });
    const tabs = screen.getByRole("navigation", { name: "My PC" });
    expect(tabs.compareDocumentPosition(customize) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(customize);
    expect(screen.getByRole("button", { name: "Orange" })).toBeTruthy();
  });
});

describe("A part's page", () => {
  it("keeps the graphics card open when Escape closes Which card is it?, and gives the keyboard back to Change", async () => {
    await openPart(/^Graphics card/);
    fireEvent.click(screen.getByRole("tab", { name: "Specs" }));
    const change = screen.getByRole("button", { name: "Change…" });
    fireEvent.click(change);
    expect(screen.getByRole("dialog", { name: /Which .* is it\?/ })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: /Which .* is it\?/ })).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "NVIDIA GeForce RTX 4070 SUPER" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Specs" }).getAttribute("aria-selected")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change…" })));
  });

  it("names the limit one way on Specs, without the card's idle clock", async () => {
    await openPart(/^Graphics card/);
    fireEvent.click(screen.getByRole("tab", { name: "Specs" }));
    const specs = document.querySelector<HTMLElement>(".part-body")!;
    expect(within(specs).getAllByText("Made for up to")).toHaveLength(1);
    expect(within(specs).queryByText("Safe limit")).toBeNull();
    // The clock now stands against the one it boosts to, never alone as if it were the card's.
    expect(within(specs).queryByText("Clock")).toBeNull();
    expect(within(specs).getByRole("columnheader", { name: "Boost" })).toBeTruthy();
  });

  it("keeps the small heat line over the tabs, Sensors included, so they don't move", async () => {
    await openPart(/^Graphics card/);
    const lede = document.querySelector<HTMLElement>(".part-lede")!;
    fireEvent.click(screen.getByRole("tab", { name: "Sensors" }));
    expect(within(lede).getByRole("img").getAttribute("aria-label")).toMatch(/limit/);
    fireEvent.click(screen.getByRole("tab", { name: "Manual" }));
    expect(within(lede).getByRole("img").getAttribute("aria-label")).toMatch(/limit/);
  });

  it("starts another part on its own first tab when the address moves to it", async () => {
    await openPart(/^Graphics card/);
    fireEvent.click(screen.getByRole("tab", { name: "Manual" }));
    await act(async () => { location.hash = "pc/ssd"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    await screen.findByRole("heading", { level: 1, name: "Storage" });
    await waitFor(() => expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Drives"));
  });

  it("puts every part's tabs in a row under the head, the same place on every part", async () => {
    await openPart(/^Memory/);
    const tabs = screen.getByRole("tablist");
    expect(tabs.closest(".part-head")).toBeNull();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Specs", "Sensors", "Test", "Manual", "Upgrade"]);
  });

  it("takes the power supply's model once, then names it, and keeps its wattage with the Upgrades tab's", async () => {
    await openPart(/^Power supply/);
    expect(screen.getByRole("heading", { level: 2, name: "Rig can't see your power supply" })).toBeTruthy();
    // One way to add it, and the keyboard goes to the field to fill in.
    expect(screen.queryByRole("button", { name: "Find its manual" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add its model…" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Maker")));
    fireEvent.change(screen.getByLabelText("Maker"), { target: { value: "Corsair" } });
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "RM750x" } });
    fireEvent.click(screen.getByRole("button", { name: "Find manual" }));
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Corsair RM750x" })).toBeTruthy();
    expect(screen.getByText(/You added it/)).toBeTruthy();
    expect(screen.queryByText(/Rig can't see your power supply/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/What wattage is your Corsair RM750x\?/), { target: { value: "750" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText(/Your power supply:/).textContent).toMatch(/750 W/);
    expect(JSON.parse(localStorage.getItem("rig.shop.demo-atlas")!).psuW).toBe(750);
  });

  it("moves the keyboard into the Storage Sense card when it opens", async () => {
    await openPart(/Storage/);
    fireEvent.click((await screen.findByText("Clear leftovers")).closest("button")!);
    const open = await screen.findByRole("button", { name: "Turn on Storage Sense…" }, { timeout: 10000 });
    fireEvent.click(open);
    await waitFor(() => expect(document.activeElement?.classList.contains("fs-lead")).toBe(true));
  });
});
