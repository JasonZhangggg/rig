// The motherboard on My PC: a close-up board you can move around and point at, and a Slots tab that says
// what's plugged in where, from what Windows reports.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { BoardHover } from "../src/boardScene";
import type { Change } from "@rig/core";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
// pdf.js needs a real browser: the manual viewer draws nothing here.
vi.mock("../src/manuals/pdf", () => ({
  loadPdfjs: async () => { throw new Error("No pdf.js in tests"); },
  closePdf: async () => {},
  readPdf: async () => ({ pages: [], pageCount: 0 }),
  renderPage: async () => ({ pageCount: 12, height: 900 }),
  isCancelled: () => false,
}));

// The board view's calls, and its pointer, without WebGL.
const board = vi.hoisted(() => ({ calls: [] as [string, unknown][], point: null as ((h: BoardHover | null) => void) | null, shape: null as null | { form: string; source: string; layoutFrom?: string }, intro: undefined as boolean | undefined }));
vi.mock("../src/boardScene", async (real) => ({
  ...(await real<typeof import("../src/boardScene")>()),
  createBoardScene: (_el: HTMLElement, shape: typeof board.shape, opts: { onHover?: (h: BoardHover | null) => void; intro?: boolean }) => {
    board.shape = shape;
    board.intro = opts.intro;
    board.point = opts.onHover ?? null;
    const rec = (name: string) => (arg?: unknown) => { board.calls.push([name, arg]); };
    return {
      highlight: rec("highlight"), hover: rec("hover"), reset: rec("reset"), setUsage: rec("setUsage"), setHeat: rec("setHeat"), dispose: rec("dispose"), stats: () => ({ frames: 0 }),
      setCables: rec("setCables"), hoverCable: rec("hoverCable"), focusCable: rec("focusCable"), setPlan: rec("setPlan"),
    };
  },
}));

const { RigApp } = await import("../src/App");
// jsdom has no PointerEvent, so a pointer would carry no type; a mouse event with a pointer type stands in.
if (!("PointerEvent" in window)) {
  class PointerEvent extends MouseEvent {
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerType = init.pointerType ?? "mouse"; }
  }
  Object.assign(window, { PointerEvent });
}
const { pinGroups } = await import("../src/boardScene");
const { closeManual, openManual } = await import("../src/manuals/viewerState");
const { resolveBuild } = await import("@rig/core");

beforeEach(() => {
  location.hash = "";
  localStorage.clear();
  board.calls = [];
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("min-width: 1101px"), media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => { act(() => closeManual()); cleanup(); vi.unstubAllGlobals(); });

type Inv = {
  board: { manufacturer: string; product: string; biosDate?: string }; memory: { modules: { speedMhz?: number; slot?: string }[] }; displays: { gpu?: string }[];
  disks: { model: string; sizeGb: number; media: string; number?: number }[]; volumes: { letter: string; label?: string; sizeGb: number; freeGb: number; disk?: number }[];
};
type DemoPCs = { pcs: Record<string, { inv: Inv; changes: Change[] }> };

/**
 * Opens the board on My PC. With `named`, the board as Windows names it on another PC: maker and product. With `tweak`,
 * a change to what this PC's Windows reports first.
 */
async function openBoard(named?: { manufacturer: string; product: string }, tweak?: (inv: Inv) => void, past?: (changes: Change[]) => void) {
  location.hash = "pc";
  const client = new DemoClient();
  client.shelf.delay = 0;
  if (named) Object.assign((client as unknown as DemoPCs).pcs["demo-atlas"].inv.board, named);
  tweak?.((client as unknown as DemoPCs).pcs["demo-atlas"].inv);
  past?.((client as unknown as DemoPCs).pcs["demo-atlas"].changes);
  render(<RigApp client={client} />);
  fireEvent.click(await screen.findByRole("button", { name: /^Motherboard/ }));
  fireEvent.click(await screen.findByRole("tab", { name: "Slots" }));
  await waitFor(() => expect(board.calls.length).toBeGreaterThan(0), { timeout: 5000 });
  return client;
}
const group = (title: string) => screen.getByRole("heading", { name: title }).closest("li")!;
/** A group past memory and drives is one line until it's pressed. */
const unfold = (title: string) => { const g = group(title); fireEvent.click(within(g).getByRole("button", { name: title, expanded: false })); return g; };

describe("The motherboard on My PC", () => {
  it("draws MSI's Tomahawk from its own layout when Windows adds MSI's MS-7D75 code to its name", async () => {
    await openBoard({ manufacturer: "Micro-Star International Co., Ltd.", product: "MAG B650 TOMAHAWK WIFI (MS-7D75)" });
    expect(board.shape).toMatchObject({ form: "atx", source: "detected", layoutFrom: resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board.layoutFrom });
  });

  it("draws a mini-ITX board Rig has no layout for at mini-ITX size, with its two memory slots", async () => {
    await openBoard({ manufacturer: "Gigabyte Technology Co., Ltd.", product: "B650I AORUS ULTRA" });
    expect(board.shape).toMatchObject({ form: "itx", source: "estimated" });
    expect(within(group("Memory")).getByText(/of 2 in use$/)).toBeTruthy();
  });

  it("has no Heat toggle on My PC", async () => {
    location.hash = "pc";
    render(<RigApp client={new DemoClient()} />);
    await screen.findByRole("button", { name: /^Motherboard/ });
    expect(screen.queryByRole("button", { name: "Heat" })).toBeNull();
  });

  it("has a Slots tab, with each memory stick in its slot", async () => {
    await openBoard();
    const memory = group("Memory");
    expect(within(memory).getByText("2 of 4 in use")).toBeTruthy();
    expect(within(memory).getByRole("button", { name: /^Memory slot A2 \(A2\): in use, 16 GB Corsair/ })).toBeTruthy();
    expect(within(memory).getByRole("button", { name: /^Memory slot A1 \(A1\): free/ })).toBeTruthy();
  });

  it("shows the NVMe drive in the board's first M.2 slot, and says it can't see the front panel", async () => {
    await openBoard();
    expect(within(group("M.2 drives")).getByText("1 of 3 in use")).toBeTruthy();
    expect(within(group("M.2 drives")).getByRole("button", { name: "Samsung 990 PRO, 2 TB, in M2_1. Show on the board" })).toBeTruthy();
    expect(within(group("M.2 drives")).getByRole("button", { name: /\(M2_2\): free/ })).toBeTruthy();
    // The headers say what each is for before the code printed on the board, and that Windows can't see into them.
    expect(within(group("Front panel, USB, audio and lighting")).getByText("Windows can't see these")).toBeTruthy();
    const headers = within(unfold("Front panel, USB, audio and lighting"));
    expect(headers.getAllByRole("button", { name: /Show on the board/ }).map((b) => b.textContent)).toEqual(["Power buttonJFP1", "SpeakerJFP2", "Front USB 2JUSB1", "Front USB 2JUSB2", "Front USB-CJUSB3", "Front USB 3JUSB4", "AudioJAUD1", "LightsJARGB_V2_1", "LightsJARGB_V2_2", "LightsJRGB1"]);
    // Where the positions came from, in plain words, not a note about how they were made.
    expect(screen.getByText(/Positions are close, not exact\./)).toBeTruthy();
    expect(screen.queryByText(/Placed by hand|traced/)).toBeNull();
  });

  it("on a board Rig has no layout for, names the headers by kind without empty brackets, and counts only what's in use", async () => {
    await openBoard({ manufacturer: "Micro-Star International Co., Ltd.", product: "Z370-A PRO (MS-7B48)" });
    expect(board.shape).toMatchObject({ source: "estimated" });
    const headers = group("Front panel, USB, audio and lighting");
    expect(within(headers).getAllByRole("button", { name: /Show on the board/, hidden: true }).map((b) => b.textContent)).toEqual(["Power buttonJFP1", "Front USB 2", "Front USB 3", "Audio"]);
    expect(headers.textContent).not.toContain("()");
    expect(within(group("Expansion slots")).getByText("1 in use")).toBeTruthy();
    expect(within(group("M.2 drives")).getByText("1 in use")).toBeTruthy();
  });

  it("lists each M.2 drive as one row, its name, size and slot once, with the free slots after it", async () => {
    await openBoard();
    const m2 = group("M.2 drives");
    const row = within(m2).getByRole("button", { name: /^Samsung 990 PRO/ });
    expect([...row.children].map((c) => c.textContent)).toEqual(["Samsung 990 PRO", "2 TB", "x2 4.0 of x4 4.0", "M2_1"]);
    // Nothing under the row says it again: the slot's name shows once, the drive's once, and there's no fold with a note.
    expect(m2.textContent!.match(/M2_1/g)).toHaveLength(1);
    expect(m2.textContent!.match(/Samsung 990 PRO/g)).toHaveLength(1);
    expect(within(m2).queryByRole("button", { name: "M.2 drives" })).toBeNull();
    expect(m2.querySelector(".bu-free")?.textContent).toBe("Free slotsM2_2M2_3");
    // The hard drive is in the SATA group, with its size.
    const sata = within(group("SATA ports")).getByRole("button", { name: /^Seagate BarraCuda/ });
    expect([...sata.children].map((c) => c.textContent)).toEqual(["Seagate BarraCuda", "4 TB"]);
  });

  it("lights a drive's slot on the board while its row is pointed at, and zooms in on a click with a box to ask about it", async () => {
    await openBoard();
    const m2 = group("M.2 drives");
    const row = within(m2).getByRole("button", { name: /^Samsung 990 PRO/ });
    fireEvent.pointerEnter(row, { pointerType: "mouse" });
    expect(board.calls.at(-1)).toEqual(["hover", ["m2-1"]]);
    // Its card says how the slot is wired, not the drive the row already names.
    expect(document.querySelector(".tip")!.textContent).toBe("M.2 slot (processor, fastest)SpeedPCIe 4.0 x4, from the processor");
    fireEvent.pointerLeave(row, { pointerType: "mouse" });
    fireEvent.click(row);
    expect(board.calls.at(-1)).toEqual(["highlight", { id: "m2-1" }]);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    const ask = within(m2).getByRole("textbox", { name: "Ask about M2_1" });
    expect(ask.getAttribute("placeholder")).toBe("Ask about this slot");
    // The slot's name and the drive still show once each: the box under the row doesn't repeat them.
    expect(m2.textContent!.match(/M2_1/g)).toHaveLength(1);
    expect(within(m2).queryByText("Add the board's manual")).toBeNull();
    fireEvent.click(row);
    expect(board.calls.at(-1)?.[0]).toBe("reset");
    await waitFor(() => expect(within(m2).queryByRole("textbox")).toBeNull());
  });

  it("shows both drives of a PC whose NVMe drive names itself with a serial and whose second drive doesn't say its kind", async () => {
    await openBoard({ manufacturer: "ASRock", product: "H670M Pro RS" }, (inv) => {
      inv.disks = [
        { model: "0X331111900329A0SEA000050000001T00025000", sizeGb: 960, media: "nvme", number: 0 },
        { model: "Samsung SSD 870 EVO 500GB", sizeGb: 500, media: "unknown", number: 1 },
      ];
      inv.volumes = [{ letter: "C:", sizeGb: 893, freeGb: 400, disk: 0 }, { letter: "D:", label: "New Volume", sizeGb: 465, freeGb: 465, disk: 1 }];
    });
    const m2 = group("M.2 drives");
    // A typical board's slot count isn't this board's, so only what's in use is counted.
    expect(within(m2).getByText("1 in use")).toBeTruthy();
    expect([...within(m2).getByRole("button", { name: /^NVMe SSD/ }).children].map((c) => c.textContent)).toEqual(["NVMe SSD", "960 GB", "x2 4.0 of x4 4.0", "M2_1"]);
    expect(within(m2).queryByText(/NVMe drive\./)).toBeNull();
    // Rig has no SATA ports on record for this board, so the row has nothing to light: it reads, it doesn't click.
    const sata = group("SATA ports");
    expect(sata.querySelector(".bu-drive")?.textContent).toBe("Samsung 870 EVO500 GB");
    expect(within(sata).queryByRole("button", { name: /Samsung/ })).toBeNull();
    expect(document.body.textContent).not.toContain("0X3311");
  });

  it("says what's in a slot in a card, under the pointer or on Tab", async () => {
    await openBoard();
    const memory = group("Memory");
    const used = within(memory).getByRole("button", { name: /^Memory slot A2 \(A2\): in use/ });
    fireEvent.pointerEnter(used, { pointerType: "mouse" });
    expect(document.querySelector(".tip")!.textContent).toMatch(/^Memory slot A2In use16 GB Corsair/);
    fireEvent.pointerLeave(used, { pointerType: "mouse" });
    expect(document.querySelector(".tip")).toBeNull();
    const free = within(memory).getByRole("button", { name: /^Memory slot A1 \(A1\): free/ });
    fireEvent.focus(free);
    expect(document.querySelector(".tip")!.textContent).toBe("Memory slot A1Free");
    fireEvent.blur(free);
    expect(document.querySelector(".tip")).toBeNull();
  });

  it("says to pick a header to see its pins, and a pick shows them", async () => {
    await openBoard();
    const headers = group("Front panel, USB, audio and lighting");
    fireEvent.click(within(headers).getByRole("button", { name: "Front panel, USB, audio and lighting" }));
    expect(within(headers).getByText(/Pick one to see its pins\./)).toBeTruthy();
    expect(within(headers).queryByText(/Point at/)).toBeNull();
    fireEvent.click(within(headers).getByRole("button", { name: /^Front panel header \(JFP1\)/ }));
    expect(board.calls.at(-1)?.[0]).toBe("highlight");
    expect(screen.getByRole("region", { name: "Front panel header (JFP1)" })).toBeTruthy();
  });

  it("on a phone, brings the board back into view when a header further down is picked", async () => {
    await openBoard();
    const stage = document.querySelector(".board-stage")!.closest<HTMLElement>(".part-stage")!;
    const scrolled = vi.fn();
    vi.stubGlobal("scrollBy", scrolled);
    // Scrolled down the list: the board is well above the screen.
    stage.getBoundingClientRect = () => ({ top: -1380, bottom: -900 } as DOMRect);
    unfold("Front panel, USB, audio and lighting");
    const jfp1 = () => within(group("Front panel, USB, audio and lighting")).getByRole("button", { name: /^Front panel header \(JFP1\)/ });
    // On a wide screen the board sits beside the list, so the page stays where it is.
    fireEvent.click(jfp1());
    expect(scrolled).not.toHaveBeenCalled();
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("max-width: 760px"), media: q, addEventListener() {}, removeEventListener() {} }));
    fireEvent.click(jfp1());
    // Up by the board's distance above the screen, plus room for the bar over the page.
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(scrolled.mock.calls[0][0].top).toBeLessThanOrEqual(-1380);
    // Already in view, it stays put.
    scrolled.mockClear();
    stage.getBoundingClientRect = () => ({ top: 60, bottom: 540 } as DOMRect);
    fireEvent.click(within(group("Memory")).getByRole("button", { name: /^Memory slot B2/ }));
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("lights a row's slots on the board while it's pointed at, and zooms in on a click", async () => {
    await openBoard();
    const memory = group("Memory");
    fireEvent.pointerEnter(memory);
    expect(board.calls.at(-1)).toEqual(["hover", ["dimm-0", "dimm-1", "dimm-2", "dimm-3"]]);
    fireEvent.click(within(memory).getByRole("button", { name: /^Memory slot B2/ }));
    expect(board.calls.at(-1)).toEqual(["highlight", { id: "dimm-3" }]);
  });

  it("says what's in a slot when the board is pointed at, and lights its row", async () => {
    await openBoard();
    act(() => board.point!({ id: "dimm-1", x: 100, y: 100 }));
    const tip = document.querySelector(".board-tip")!;
    expect(tip.textContent).toContain("Memory slot A2");
    expect(tip.textContent).toContain("16 GB Corsair, 6000 MT/s");
    expect(group("Memory").classList.contains("is-lit")).toBe(true);
    act(() => board.point!(null));
    expect(document.querySelector(".board-tip")).toBeNull();
  });

  it("shows where the board runs warm, each spot lighting its heatsink, which warms on the board as it nears its limit", async () => {
    await openBoard();
    const heat = group("Heat");
    const cells = within(heat).getAllByRole("button");
    expect(cells.map((c) => c.textContent!.replace(/\d+/, "N"))).toEqual(["Socket N°", "Power N°", "Chipset N°"]);
    expect(cells[1].getAttribute("aria-label")).toMatch(/^Power delivery: \d+°C, (well within its limit|warm, within its limit|near its limit)\. Show on the board$/);
    fireEvent.pointerEnter(cells[1], { pointerType: "mouse" });
    expect(board.calls.at(-1)).toEqual(["hover", ["vrm-top", "vrm-left"]]);
    expect(document.querySelector(".tip")!.textContent).toMatch(/^Power delivery(Well within its limit|Warm, within its limit|Near its limit)$/);
    fireEvent.click(cells[1]);
    expect(board.calls.at(-1)).toEqual(["highlight", { id: "vrm-top" }]);
    const warm = board.calls.filter(([n]) => n === "setHeat").at(-1)?.[1] as { items: string[]; level: number }[];
    expect(warm.map((w) => w.items)).toEqual([["socket"], ["vrm-top", "vrm-left"], ["chipset"]]);
    for (const w of warm) expect(w.level).toBeGreaterThanOrEqual(0);
    // The heatsink's card on the board says how warm it is now.
    act(() => board.point!({ id: "vrm-left", x: 100, y: 100 }));
    expect(document.querySelector(".board-tip")!.textContent).toMatch(/^Power heatsink\d+°C now$/);
  });

  it("gives the board's heat in the unit picked", async () => {
    localStorage.setItem("rig.tempUnit", "f");
    await openBoard();
    const cells = within(group("Heat")).getAllByRole("button");
    expect(cells[1].getAttribute("aria-label")).toMatch(/^Power delivery: \d+°F, /);
    // °F figures for board heat run past 100; the Celsius number would stay under it.
    expect(Number(/(\d+)°/.exec(cells[1].textContent!)![1])).toBeGreaterThan(100);
    act(() => board.point!({ id: "vrm-left", x: 100, y: 100 }));
    expect(document.querySelector(".board-tip")!.textContent).toMatch(/^Power heatsink\d+°F now$/);
  });

  it("says when memory runs below its kit's speed, and marks its slots on the board and in the list", async () => {
    await openBoard(undefined, (inv) => { inv.memory = { ...inv.memory, modules: inv.memory.modules.map((m) => ({ ...m, speedMhz: 4800 })) }; });
    const memory = group("Memory");
    const said = within(memory).getByText(/^Runs at 4800 MT\/s\./).closest("li")!;
    expect(said.textContent).toBe("Runs at 4800 MT/s. This kit is made for 6000 MT/s. Turning on EXPO in the BIOS lets it run at full speed.");
    fireEvent.pointerEnter(said);
    expect(board.calls.at(-1)).toEqual(["hover", ["dimm-1", "dimm-3"]]);
    expect(within(memory).getByRole("button", { name: /^Memory slot A2 \(A2\)/ }).classList.contains("is-slow")).toBe(true);
    expect(within(memory).getByRole("button", { name: /^Memory slot A1 \(A1\)/ }).classList.contains("is-slow")).toBe(false);
    const marks = board.calls.filter(([n]) => n === "setUsage").at(-1)?.[1] as Record<string, string>;
    expect(marks).toMatchObject({ "dimm-0": "free", "dimm-1": "slow", "dimm-2": "free", "dimm-3": "slow" });
    expect(document.querySelector(".bu-legend")?.textContent).toBe("In useFreeRig can't seeBelow full speed");
    act(() => board.point!({ id: "dimm-1", x: 100, y: 100 }));
    expect(document.querySelector(".board-tip")!.textContent).toContain("Runs at 4800 MT/s");
  });

  it("says how fast each slot is wired and what it shares, in its card on the board and in the list", async () => {
    await openBoard();
    act(() => board.point!({ id: "pcie1", x: 100, y: 100 }));
    expect(document.querySelector(".board-tip-spec")?.textContent).toBe("PCIe 4.0 x16, from the processor");
    act(() => board.point!({ id: "m2-3", x: 100, y: 100 }));
    expect([...document.querySelectorAll(".board-tip-spec")].map((e) => e.textContent)).toEqual(["PCIe 4.0 x4, from the chipset", "With something in both, M2_3 and PCI_E2 each run at x2."]);
    act(() => board.point!(null));
    const m23 = within(group("M.2 drives")).getByRole("button", { name: /\(M2_3\): free/ });
    fireEvent.pointerEnter(m23, { pointerType: "mouse" });
    expect(document.querySelector(".tip")!.textContent).toBe("M.2 slot (chipset)SpeedPCIe 4.0 x4, from the chipsetFree. With something in both, M2_3 and PCI_E2 each run at x2.");
    // A slot Rig knows nothing more about keeps its short card.
    fireEvent.pointerLeave(m23, { pointerType: "mouse" });
    fireEvent.focus(within(group("Memory")).getByRole("button", { name: /^Memory slot A1 \(A1\): free/ }));
    expect(document.querySelector(".tip")!.textContent).toBe("Memory slot A1Free");
  });

  it("shows where an upgrade goes: an outline in its slot and a line on why, gone when it's picked again or the tab closes", async () => {
    await openBoard();
    const plan = screen.getByRole("group", { name: "Where an upgrade goes" });
    expect(within(plan).getAllByRole("button").map((b) => b.textContent)).toEqual(["Memory", "SSD", "Graphics card"]);
    // Calm until asked: no outline, one quiet line.
    expect(board.calls.filter(([n]) => n === "setPlan").at(-1)?.[1] ?? null).toBeNull();
    expect(document.querySelector(".bu-plan-says")?.textContent).toBe("Pick a part to see its slot.");

    fireEvent.click(within(plan).getByRole("button", { name: "SSD" }));
    expect(within(plan).getByRole("button", { name: "SSD" }).getAttribute("aria-pressed")).toBe("true");
    expect(board.calls.filter(([n]) => n === "setPlan").at(-1)).toEqual(["setPlan", ["m2-2"]]);
    expect(board.calls.at(-1)).toEqual(["highlight", { id: "m2-2" }]);
    expect(document.querySelector(".bu-plan-says")?.textContent).toBe("Add an NVMe SSD in M2_2. It's the fastest free slot, PCIe 4.0 x4, from the processor. Windows doesn't say which slot each drive is in, so check this one is empty first.");

    // Two sticks light where they are, without moving the board.
    fireEvent.click(within(plan).getByRole("button", { name: "Memory" }));
    expect(board.calls.filter(([n]) => n === "setPlan").at(-1)).toEqual(["setPlan", ["dimm-0", "dimm-2"]]);
    expect(board.calls.at(-1)).toEqual(["hover", ["dimm-0", "dimm-2"]]);
    expect(document.querySelector(".bu-plan-says b")?.textContent).toBe("Add two sticks in A1 and B1.");

    fireEvent.click(within(plan).getByRole("button", { name: "Memory" }));
    expect(board.calls.filter(([n]) => n === "setPlan").at(-1)).toEqual(["setPlan", null]);
    fireEvent.click(within(plan).getByRole("button", { name: "Graphics card" }));
    fireEvent.click(screen.getByRole("tab", { name: "Cables" }));
    expect(board.calls.filter(([n]) => n === "setPlan").at(-1)).toEqual(["setPlan", null]);
  });

  it("lists the rear ports folded away, and opens to say so when a screen is on the board's video out", async () => {
    await openBoard();
    const rear = group("Back panel");
    expect(within(rear).getByRole("button", { name: "Back panel" }).getAttribute("aria-expanded")).toBe("false");
    unfold("Back panel");
    expect(within(rear).getAllByRole("button", { name: /Show on the board$/ }).map((b) => b.textContent)).toEqual([
      "HDMI", "DisplayPort", "USB-C 20Gbps", "USB 10Gbps ×3", "USB 5Gbps ×4", "USB 2.0 ×2", "2.5G LAN", "Audio",
    ]);
    fireEvent.click(within(rear).getByRole("button", { name: "USB 2.0 ×2. Show on the board" }));
    expect(board.calls.at(-1)).toEqual(["highlight", { id: "io" }]);
    cleanup();

    await openBoard(undefined, (inv) => { inv.displays[1].gpu = "AMD Radeon(TM) Graphics"; });
    const flagged = group("Back panel");
    expect(within(flagged).getByRole("button", { name: "Back panel" }).getAttribute("aria-expanded")).toBe("true");
    expect(within(flagged).getByRole("button", { name: "HDMI: Dell P2422H. Show on the board" }).className).toMatch(/is-used.*is-slow/);
    expect(flagged.querySelector(".bu-checks")?.textContent).toBe("A screen is on the board. Dell P2422H is plugged into the board's HDMI port, so it runs on the processor's graphics. Plugged into the graphics card, games run much faster on it.");
  });

  it("names the pin under the pointer on a header", async () => {
    await openBoard();
    const fp = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board.items.find((i) => i.id === "fp")!;
    const reset = pinGroups(fp).find((g) => g.name === "Reset")!.pins[0].index;
    act(() => board.point!({ id: "fp", pin: reset, x: 100, y: 100 }));
    expect(document.querySelector(".board-tip-pin")?.textContent).toMatch(/^Pin \d+: Reset/);
  });

  it("marks the slots in use and the free ones on the board, and leaves unmarked what Rig can't place", async () => {
    await openBoard();
    const marks = board.calls.filter(([n]) => n === "setUsage").at(-1)?.[1] as Record<string, string>;
    expect(marks).toMatchObject({ "dimm-0": "free", "dimm-1": "used", "dimm-2": "free", "dimm-3": "used", pcie1: "used" });
    expect(marks).toMatchObject({ "m2-1": "used", "m2-2": "free", "m2-3": "free" });
    expect(marks.fp).toBeUndefined();
    // One key for the marks, under the list beside the board, not a second one with other swatches over the board.
    expect(document.querySelector(".board-key")).toBeNull();
    expect(document.querySelector(".bu-legend")?.textContent).toBe("In useFreeRig can't see");
  });

  it("turns and moves with the same mouse buttons as the whole PC, zooms with Ctrl so the wheel scrolls the page, and goes back to all parts", async () => {
    await openBoard();
    expect(screen.getByText(/^Drag to turn, right-drag to move, Ctrl \+ scroll to zoom/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "All parts" }));
    expect(await screen.findByRole("list", { name: "Parts" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "All parts" })).toBeNull();
  });

  it("shows the board at once, with no fade, when motion is reduced", async () => {
    localStorage.setItem("rig.appearance.v1", JSON.stringify({ motion: "reduce" }));
    await openBoard();
    expect(board.intro).toBe(false);
    cleanup();
    localStorage.clear();
    await openBoard();
    expect(board.intro).toBe(true);
  });

  it("puts Reset view back to the whole board", async () => {
    await openBoard();
    fireEvent.click(screen.getByRole("button", { name: "Reset view" }));
    expect(board.calls.at(-1)?.[0]).toBe("reset");
  });

  it("has a Cables tab with each power cable in the order to plug them in, drawn on the board", async () => {
    await openBoard();
    fireEvent.click(screen.getByRole("tab", { name: "Cables" }));
    const rows = within(screen.getByRole("list", { name: "Power cables" })).getAllByRole("button");
    expect(rows.map((r) => r.getAttribute("aria-label"))).toEqual([
      "1. Processor power (CPU_PWR1): 8-pin CPU cable from the supply's CPU port. Show on the board",
      "2. Second processor power (CPU_PWR2): 4-pin CPU cable from the supply's CPU port. Show on the board",
      "3. Board power (ATX_PWR1): 24-pin cable from the supply's MB or ATX port. Show on the board",
      "4. Graphics card power: 16-pin cable from the supply's PCIe or VGA port. Show on the board",
    ]);
    expect(within(rows[1]).getByText("Optional")).toBeTruthy();
    expect(within(rows[3]).getByText("Usual spot")).toBeTruthy();
    expect(screen.getByText(/wired differently/)).toBeTruthy();
    const drawn = board.calls.filter(([n]) => n === "setCables").at(-1)?.[1] as { id: string; to: string | null; card?: unknown }[];
    expect(drawn.map((c) => [c.id, c.to])).toEqual([["eps", "eps"], ["eps2", "eps2"], ["atx24", "atx24"], ["gpu", null]]);
    // The card the demo's owner picked, MSI's Ventus 2X, at its own size.
    expect(drawn[3].card).toMatchObject({ length: 242, height: 125, thick: 43 });
  });

  it("lights a cable on the board while its row is pointed at, zooms to its plug on a click, and takes the cables off on leaving the tab", async () => {
    await openBoard();
    fireEvent.click(screen.getByRole("tab", { name: "Cables" }));
    const gpu = screen.getByRole("button", { name: /^4\. Graphics card power/ });
    fireEvent.pointerEnter(gpu);
    expect(board.calls.at(-1)).toEqual(["hoverCable", "gpu"]);
    fireEvent.click(gpu);
    expect(board.calls.at(-1)).toEqual(["focusCable", "gpu"]);
    fireEvent.click(screen.getByRole("tab", { name: "Slots" }));
    expect(board.calls.filter(([n]) => n === "setCables").at(-1)).toEqual(["setCables", null]);
  });
  it("says where the BIOS's own controls are on its tab, turns the board to the Flash BIOS button, and says when the BIOS is old", async () => {
    await openBoard(undefined, (inv) => { inv.board.biosDate = "Nov 2024"; });
    fireEvent.click(screen.getByRole("tab", { name: "BIOS" }));
    const spot = (await screen.findByRole("heading", { name: "On the board" })).closest<HTMLElement>(".bios-spot")!;
    expect(spot.querySelector(".bios-age")!.textContent).toMatch(/^From November 2024, over 2 years ago\. A newer one is likely out\.$/);
    const rows = [...spot.querySelectorAll("li")].map((li) => li.querySelector("b")!.textContent);
    expect(rows).toEqual(["Flash BIOS button", "Reset BIOS settings (JBAT1 jumper)"]);
    // Rig doesn't know where JBAT1 sits on its drawing, so it points to the manual rather than guess.
    expect(within(spot).getByRole("button", { name: "Find it in the manual" })).toBeTruthy();
    fireEvent.click(within(spot).getByRole("button", { name: "Show on the board" }));
    expect((await screen.findByRole("tab", { name: "Slots" })).getAttribute("aria-selected")).toBe("true");
    await waitFor(() => expect(board.calls.filter(([n]) => n === "highlight").at(-1)).toEqual(["highlight", { id: "io" }]));
  });

  it("restarts into BIOS from the BIOS tab with the chat's read and Windows' prompt, keeps Cancel across tabs, and says setup won't open after Cancel", async () => {
    const client = await openBoard();
    const preview = vi.spyOn(client, "previewStep");
    fireEvent.click(screen.getByRole("tab", { name: "BIOS" }));
    const card = await screen.findByRole("region", { name: "Restart into BIOS" });
    expect(within(card).getByText("BIOS settings are changed in its setup screen. Rig can restart Atlas into it for you.")).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "Restart into BIOS…" }));
    // The same op as the chat's button, its name alone.
    expect(preview).toHaveBeenCalledWith("demo-atlas", { kind: "native", op: { name: "restartToFirmware" } }, false);
    fireEvent.click(await within(card).findByRole("button", { name: "Restart in 1 minute" }, { timeout: 4000 }));
    expect((await within(card).findByRole("timer", {}, { timeout: 4000 })).textContent).toMatch(/^Restarting in (1:00|0:5\d)\. Save your work now\. BIOS setup opens next\.$/);
    // Leaving the tab during the minute keeps the countdown and its Cancel.
    fireEvent.click(screen.getByRole("tab", { name: "Slots" }));
    fireEvent.click(screen.getByRole("tab", { name: "BIOS" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel restart" }));
    expect(await screen.findByText("Restart cancelled. Atlas starts Windows as usual next time.", {}, { timeout: 4000 })).toBeTruthy();
  });

  it("shows on the BIOS tab what changed after the last restart into setup, and what didn't", async () => {
    const says = "Since the restart into BIOS setup: Secure Boot is on now, was off; memory runs faster: 6000 MT/s now, was 4800 MT/s. As before: the security chip (TPM) on, virtualization on, boot mode UEFI, BIOS version 7D75v1H.";
    await openBoard(undefined, undefined, (changes) => changes.push({
      id: "restart1", machineId: "demo-atlas", at: "2026-12-03T10:00:00.000Z", title: "Restarted into BIOS setup", by: "rig", status: "applied", why: "", diff: [], result: says, tier: 3,
      applied: [{ step: { kind: "native", op: { name: "restartToFirmware" } }, undo: { kind: "native", id: "u-restart1", outside: [], fingerprint: "f" }, rows: [] }],
    }));
    fireEvent.click(screen.getByRole("tab", { name: "BIOS" }));
    const card = await screen.findByRole("region", { name: "Restart into BIOS" });
    const after = await within(card).findByRole("status");
    expect(after.textContent).toBe(`After the restart into setup on Dec 3${says}`);
    expect(within(card).getByRole("button", { name: "Restart into BIOS…" })).toBeTruthy();
  });

  it("says why the BIOS tab won't restart while drive encryption is on, and points to the recovery key", async () => {
    const client = await openBoard();
    const refused = "Drive encryption (BitLocker or device encryption) is on for drive C:, so Rig won't restart into BIOS setup: a firmware change can make Windows ask for the BitLocker recovery key at the next start. First make sure your recovery key is saved (Rig's Safety tab shows whether it's in your Microsoft account), then press the PC's setup key (often Del, F2 or F10) as it starts.";
    vi.spyOn(client, "previewStep").mockResolvedValue({ outcome: "refused", verdict: { status: "refused", why: "refused", refused, commands: [], rulesVersion: 1 } } as never);
    fireEvent.click(screen.getByRole("tab", { name: "BIOS" }));
    const card = await screen.findByRole("region", { name: "Restart into BIOS" });
    fireEvent.click(within(card).getByRole("button", { name: "Restart into BIOS…" }));
    expect(await within(card).findByText(refused)).toBeTruthy();
    expect(within(card).getByText("Nothing changed")).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Restart in 1 minute" })).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "Check your recovery key" }));
    await waitFor(() => expect(location.hash).toBe("#safety"));
    // At the recovery key itself, not the top of a page that has it somewhere.
    expect(await screen.findByRole("dialog", { name: "Drive encryption" })).toBeTruthy();
  });

  it("shows each BIOS setting as one row: why it matters, its own manual page, its value at the end, and Show me how where it's off", async () => {
    const client = await openBoard();
    vi.spyOn(client, "firmware").mockResolvedValue({ secureBoot: "off", tpm: "on", virtualization: "on", bootMode: "UEFI", memorySpeed: 6000, driveEncryption: "on" });
    fireEvent.click(screen.getByRole("tab", { name: "BIOS" }));
    const card = await screen.findByRole("region", { name: "BIOS settings" });
    const list = await within(card).findByRole("list", { name: "BIOS settings" });
    await waitFor(() => expect(within(list).queryByText("Reading…")).toBeNull(), { timeout: 4000 });
    const row = (name: string) => within([...list.querySelectorAll("li")].find((li) => li.querySelector("b")!.textContent === name)!);
    // Each once, with its value; memory reads against its rated speed, and only what's off has a dot.
    expect([...list.querySelectorAll("li")].map((li) => [li.querySelector("b")!.textContent, li.querySelector(".dv-state")!.textContent, !!li.querySelector(".dv-dot")])).toEqual([
      ["Memory speed (EXPO)", "6000 of 6000 MT/s", false],
      ["Secure Boot", "Off", true],
      ["Security chip (TPM)", "On", false],
      ["Virtualization", "On", false],
      ["Boot mode", "UEFI", false],
    ]);
    expect(row("Secure Boot").getByText("Windows 11 needs it. It stops malware that loads before Windows.", { exact: false })).toBeTruthy();
    // The tab's one main action is Show me how on the setting that's off, as the filled button; the rest are text buttons.
    const how = within(card).getAllByRole("button", { name: /^Show me how/ });
    expect(how.map((b) => [b.getAttribute("aria-label"), b.className])).toEqual([["Show me how: Secure Boot", "btn primary sm"]]);
    expect(within(card).getByRole("button", { name: "Ask if there's a newer one" }).className).toBe("btn sm");
    expect(screen.getByRole("button", { name: "Restart into BIOS…" }).className).toBe("btn sm");
    // The board's manual has been read: each setting links to the page that says where it is, found by its own words.
    const pages = await waitFor(() => {
      const found = [...list.querySelectorAll(".bios-page")].map((b) => b.getAttribute("aria-label"));
      expect(found).toHaveLength(5);
      return found;
    }, { timeout: 4000 });
    expect(pages).toEqual([
      "Memory speed (EXPO) in your manual, page 7",
      "Secure Boot in your manual, page 2",
      "Security chip (TPM) in your manual, page 2",
      "Virtualization in your manual, page 6",
      "Boot mode in your manual, page 3",
    ]);
    fireEvent.click(row("Virtualization").getByRole("button", { name: "Virtualization in your manual, page 6" }));
    expect(((await screen.findByRole("textbox", { name: "Page number" })) as HTMLInputElement).value).toBe("6");
    act(() => closeManual());
    // Show me how asks the chat beside the page. Its steps say where the manual puts Secure Boot, and the restart under them says BIOS too.
    fireEvent.click(how[0]);
    const step = await screen.findByText("Open Settings, then Security, then Secure Boot.", undefined, { timeout: 4000 });
    const answer = within(step.closest(".msg")! as HTMLElement);
    // The page it names opens from the sentence itself.
    const page = answer.getByRole("button", { name: "page 2" });
    expect(page.closest("p")!.textContent).toContain("Your board's manual puts it under Settings, Security (page 2).");
    expect(answer.getByText("Set Secure Boot to Enabled.")).toBeTruthy();
    expect(await answer.findByRole("button", { name: "Restart into BIOS…" }, { timeout: 4000 })).toBeTruthy();
    expect(answer.queryByText(/firmware setup/i)).toBeNull();
  });

  it("makes Restart into BIOS the BIOS tab's main action when no setting is off", async () => {
    const client = await openBoard();
    vi.spyOn(client, "firmware").mockResolvedValue({ secureBoot: "on", tpm: "on", virtualization: "on", bootMode: "UEFI", memorySpeed: 6000, driveEncryption: "off" });
    fireEvent.click(screen.getByRole("tab", { name: "BIOS" }));
    const card = await screen.findByRole("region", { name: "BIOS settings" });
    await within(card).findByText("Rig reads these and never changes them.", undefined, { timeout: 4000 });
    expect(within(card).queryByRole("button", { name: /^Show me how/ })).toBeNull();
    expect(card.querySelector(".dv-dot")).toBeNull();
    expect(screen.getByRole("button", { name: "Restart into BIOS…" }).className).toBe("btn primary sm");
  });

  it("gives the BIOS's own date on its tab, not an install date", async () => {
    await openBoard();
    fireEvent.click(screen.getByRole("tab", { name: "BIOS" }));
    const bios = await screen.findByRole("region", { name: "BIOS settings" });
    // The line under the board's name carries the version and its date, once: the date the BIOS was built, not when it was installed.
    expect(document.querySelector(".part-status")!.textContent).toMatch(/^BIOS 7D75v1H \(Mar 2026\)/);
    expect(within(bios).queryByText("Installed")).toBeNull();
    expect(within(bios).queryByText("Dated")).toBeNull();
  });

  it("keeps the BIOS tab quiet about age while the BIOS is recent", async () => {
    await openBoard();
    fireEvent.click(screen.getByRole("tab", { name: "BIOS" }));
    await screen.findByRole("heading", { name: "On the board" });
    expect(document.querySelector(".bios-age")).toBeNull();
  });
});

/** Asks Rig a question on the Ask page and waits for its answer to finish. */
async function askRig(q: string) {
  location.hash = "chat";
  const client = new DemoClient();
  client.shelf.delay = 0;
  render(<RigApp client={client} />);
  const box = await screen.findByRole("textbox", { name: "Message" });
  fireEvent.change(box, { target: { value: q } });
  fireEvent.keyDown(box, { key: "Enter" });
  await screen.findByText(/This is the demo's sample manual/, undefined, { timeout: 6000 });
}
const lastHighlight = () => board.calls.filter(([n]) => n === "highlight").at(-1)?.[1];

describe("Header names that show on the board", () => {
  it("a header name in an answer lights it on the board", async () => {
    await askRig("Where does the front panel plug in?");
    fireEvent.click(screen.getByRole("button", { name: "F_PANEL: show on board" }));
    expect(await screen.findByRole("tab", { name: "Slots" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Slots" }).getAttribute("aria-selected")).toBe("true");
    expect(location.hash).toBe("#pc/motherboard");
    // The board's own name for it, JFP1, with its pin map: the scene draws the map for a header it zooms to.
    await waitFor(() => expect(lastHighlight()).toEqual({ id: "fp" }));
    const fp = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board.items.find((i) => i.id === "fp")!;
    expect(pinGroups(fp).map((g) => g.name)).toEqual(expect.arrayContaining(["Power switch", "Reset"]));
    const slot = screen.getByRole("region", { name: "Front panel header (JFP1)" });
    expect(within(slot).getByRole("textbox", { name: "Ask about JFP1" })).toBeTruthy();
  }, 15_000);

  it("a header name becomes a button once the line is written, not while its words fade in", async () => {
    const { Answer } = await import("../src/pages/chat/Answer");
    const links = { items: resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board.items, show: vi.fn() };
    const { container, rerender } = render(<Answer text="Plug it into F_PANEL now." board={links} live />);
    expect(screen.queryByRole("button", { name: "F_PANEL: show on board" })).toBeNull();
    expect([...container.querySelectorAll(".word")].map((w) => w.textContent).join("")).toBe("Plug it into F_PANEL now.");
    rerender(<Answer text="Plug it into F_PANEL now." board={links} />);
    fireEvent.click(screen.getByRole("button", { name: "F_PANEL: show on board" }));
    expect(links.show).toHaveBeenCalledWith("fp");
  });

  it("a name the board lacks stays plain text", async () => {
    await askRig("Where do I plug in my fans?");
    expect(screen.getByRole("button", { name: "CPU_FAN: show on board" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "PUMP_FAN: show on board" })).toBeTruthy();
    // Atlas's board calls its case fan headers SYS_FAN1-4, so the manual's CHA_FAN1 could be any of them.
    expect(screen.getByText(/CHA_FAN1 \(beside the memory\)/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /CHA_FAN/ })).toBeNull();
  }, 15_000);

  it("a slot opens its manual page", async () => {
    await openBoard();
    fireEvent.click(within(unfold("Fan headers")).getByRole("button", { name: /\(CPU_FAN1\)/ }));
    expect(lastHighlight()).toEqual({ id: "cpu-fan" });
    const slot = within(screen.getByRole("region", { name: "Processor fan (CPU_FAN1)" }));
    fireEvent.click(await slot.findByRole("button", { name: "Manual page 10: Fan headers" }));
    const v = within(await screen.findByRole("dialog", { name: /MAG B650/ }));
    expect((v.getByLabelText("Page number") as HTMLInputElement).value).toBe("10");
  });

  it("a slot's card asks Rig about it, named in the question", async () => {
    await openBoard();
    act(() => board.point!({ id: "cpu-fan", x: 100, y: 100 }));
    const stage = screen.getByRole("region", { name: "3D view" });
    fireEvent.pointerDown(stage, { clientX: 10, clientY: 10, button: 0 });
    fireEvent.pointerUp(stage, { clientX: 10, clientY: 10, button: 0 });
    const slot = within(screen.getByRole("region", { name: "Processor fan (CPU_FAN1)" }));
    fireEvent.change(slot.getByRole("textbox", { name: "Ask about CPU_FAN1" }), { target: { value: "Can a pump go here?" } });
    const page = location.hash;
    fireEvent.click(slot.getByRole("button", { name: "Ask" }));
    const side = await screen.findByRole("complementary", { name: "Ask" });
    expect(await within(side).findByText("About the Processor fan (CPU_FAN1) on my motherboard: Can a pump go here?")).toBeTruthy();
    expect(location.hash).toBe(page);
  });

  it("a header name on a manual page shows it on the board", async () => {
    const client = await openBoard();
    const [manual] = await client.manuals("demo-atlas");
    act(() => openManual(manual.id, 9));
    const v = within(await screen.findByRole("dialog", { name: /MAG B650/ }));
    fireEvent.click(await v.findByRole("button", { name: "Show on your board" }));
    fireEvent.click(screen.getByRole("option", { name: "Front panel header F_PANEL" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(lastHighlight()).toEqual({ id: "fp" }));
    expect(screen.getByRole("region", { name: "Front panel header (JFP1)" })).toBeTruthy();
  });

  it("Escape closes the connector list and leaves the manual open, even after a press on the list's own words", async () => {
    const client = await openBoard();
    const [manual] = await client.manuals("demo-atlas");
    act(() => openManual(manual.id, 9));
    fireEvent.click(await within(await screen.findByRole("dialog", { name: /MAG B650/ })).findByRole("button", { name: "Show on your board" }));
    const list = screen.getByRole("dialog", { name: "Show on your board" });
    // Where a browser puts focus on such a press: the nearest thing round it that takes focus.
    within(list).getByText("Case buttons and lights").closest<HTMLElement>("[tabindex]")!.focus();
    expect(document.activeElement).toBe(list);
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect((screen.getByLabelText("Page number") as HTMLInputElement).value).toBe("9");
    fireEvent.keyDown(list, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Show on your board" })).toBeNull();
    expect(screen.getByRole("dialog", { name: /MAG B650/ })).toBeTruthy();
  });

  it("a header name on a manual page opened over the Cables tab lights it on the Slots tab", async () => {
    const client = await openBoard();
    fireEvent.click(screen.getByRole("tab", { name: "Cables" }));
    const [manual] = await client.manuals("demo-atlas");
    act(() => openManual(manual.id, 10));
    fireEvent.click(await within(await screen.findByRole("dialog", { name: /MAG B650/ })).findByRole("button", { name: "Show on your board" }));
    fireEvent.click(screen.getByRole("option", { name: "Processor fan CPU_FAN" }));
    expect(screen.getByRole("tab", { name: "Slots" }).getAttribute("aria-selected")).toBe("true");
    await waitFor(() => expect(lastHighlight()).toEqual({ id: "cpu-fan" }));
    expect(screen.getByRole("region", { name: "Processor fan (CPU_FAN1)" })).toBeTruthy();
  });

  it("opens on the whole board again after leaving My PC", async () => {
    await openBoard();
    fireEvent.click(within(unfold("Fan headers")).getByRole("button", { name: /\(CPU_FAN1\)/ }));
    fireEvent.click(screen.getByRole("button", { name: "All parts" }));
    await screen.findByRole("list", { name: "Parts" });
    board.calls = [];
    fireEvent.click(await screen.findByRole("button", { name: /^Motherboard/ }));
    fireEvent.click(await screen.findByRole("tab", { name: "Slots" }));
    await waitFor(() => expect(board.calls.some(([n]) => n === "setUsage")).toBe(true));
    expect(lastHighlight()).toBeUndefined();
    expect(document.querySelector(".bu-slot")).toBeNull();
  });
});
