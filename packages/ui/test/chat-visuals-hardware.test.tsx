// What Ask shows of the PC's own hardware: the spot on the board, the pins a wire goes on, the port a screen is in, and a
// page of the manual. pdf.js needs a real browser, so drawing a page is stood in for.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildVisual, pcBoard, resolveBuild, type BoardVisual, type ChatMessage, type PinsVisual, type PortsVisual, type VisualData, kvChats, memoryKV } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

const pdf = vi.hoisted(() => ({ drawn: [] as { page: number; width: number }[], looked: [] as (string | undefined)[], closed: 0, fail: false }));
vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
vi.mock("../src/manuals/pdf", () => ({
  lookAtPage: async (_b: ArrayBuffer, _n: number, find?: string) => { pdf.looked.push(find); if (pdf.fail) throw new Error("damaged"); return { ratio: 1.414, ring: find ? { x: 0.5, y: 0.5, w: 0.1, h: 0.02 } : null }; },
  renderPage: async (_b: ArrayBuffer, page: number, _c: HTMLCanvasElement, width: number) => { pdf.drawn.push({ page, width }); return { pageCount: 12, height: 900 }; },
  closePdf: async () => { pdf.closed++; },
  isCancelled: () => false,
}));

const { RigApp } = await import("../src/App");
const { closeManual } = await import("../src/manuals/viewerState");
const { dropCopy, hasCopy } = await import("../src/manuals/cache");
const { Board } = await import("../src/pages/chat/visuals/Board");
const { Pins } = await import("../src/pages/chat/visuals/Pins");
const { Ports } = await import("../src/pages/chat/visuals/Ports");
const { sheetFor } = await import("../src/pages/chat/visuals/Page");
const { ringFor } = await import("../src/manuals/onPage");

const BOARD_MANUAL = "demo-manual-1";
beforeAll(() => { DemoClient.pace = 0; });
beforeEach(() => { location.hash = ""; localStorage.clear(); Object.assign(pdf, { drawn: [], looked: [], closed: 0, fail: false }); });
afterEach(async () => { act(() => closeManual()); cleanup(); await dropCopy(BOARD_MANUAL); });

async function openAsk(client = new DemoClient()) {
  render(<RigApp client={client} />);
  await screen.findByText(/Things to look at/i);
  await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  await screen.findByRole("textbox", { name: "Message" });
  fireEvent.click(screen.getByRole("button", { name: "New chat" }));
}
async function ask(q: string) {
  const box = screen.getByRole("textbox", { name: "Message" });
  fireEvent.change(box, { target: { value: q } });
  fireEvent.keyDown(box, { key: "Enter" });
  await waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeTruthy(), { timeout: 10000 });
  return [...document.querySelectorAll<HTMLElement>(".msg.claude .body")].at(-1)!;
}
/** The demo tower as an answer sees it. */
async function build<T>(input: object): Promise<T> {
  const c = new DemoClient(), view = (await c.machines()).find((m) => m.id === "demo-atlas")!;
  const b = await buildVisual(input, { view, facts: null, inventory: null, now: Date.now(), manuals: [], board: () => pcBoard(view) } as unknown as VisualData);
  if ("none" in b) throw new Error(b.none);
  return b.visual as T;
}

describe("the board in an answer", () => {
  it("lights the second M.2 slot alone, with its printed name, and leads to the board", async () => {
    await openAsk();
    const body = await ask("Where is my second M.2 slot?"), card = within(body).getByRole("figure");
    within(card).getByText("MSI MAG B650 TOMAHAWK WIFI");
    within(card).getByText("M2_2", { selector: ".viz-board-names b" });
    expect([...card.querySelectorAll('[data-look="pick"]')].map((g) => g.getAttribute("data-item"))).toEqual(["m2-2"]);
    expect(card.querySelectorAll(".ld")).toHaveLength(1);
    fireEvent.click(within(card).getByRole("button", { name: "See more" }));
    await waitFor(() => expect(location.hash).toMatch(/^#pc/));
  }, 20000);

  it("names each place when there are several, all on the side they're nearest", async () => {
    const { container } = render(<Board v={await build<BoardVisual>({ what: "board", place: "memory slots" })} />);
    expect([...container.querySelectorAll(".viz-board-names b")].map((b) => b.textContent)).toEqual(["A1", "A2", "B1", "B2"]);
    expect(container.querySelector(".viz-board")!.getAttribute("data-side")).toBe("right");
  });

  it("draws a board with names made of markup as words", () => {
    const board = resolveBuild({}).board, v: BoardVisual = { kind: "board", title: "M.2 slot", board: { ...board, items: board.items.map((i) => ({ ...i, name: "<img src=x>" })) }, spots: ["m2-1"], label: "<img src=x>" };
    const { container } = render(<Board v={v} />);
    expect(container.querySelector("img")).toBeNull();
    screen.getByText("<img src=x>", { selector: ".viz-board-names b" });
  });
});

describe("a header's pins in an answer", () => {
  it("lights the power button's two pins under one name", async () => {
    await openAsk();
    const body = await ask("How do I plug in the power button?"), card = within(body).getByRole("figure");
    expect([...card.querySelectorAll(".viz-pin[data-lit]")].map((p) => p.textContent)).toEqual(["6", "8"]);
    expect([...card.querySelectorAll(".viz-pin-name")].map((n) => [n.textContent, n.hasAttribute("data-lit")])).toEqual([["Power light", false], ["Power button", true], ["Drive light", false], ["Reset button", false]]);
    // Pin 10 has no pin, and the lights' pins carry their sides.
    expect([...card.querySelectorAll(".viz-pin")].map((p) => p.textContent)).toEqual(["+", "−", "6", "8", "+", "−", "5", "7", "9"]);
  }, 20000);

  it("stands a header up when it stands up on the board", async () => {
    const { container } = render(<Pins v={await build<PinsVisual>({ what: "pins", place: "SYS_FAN1" })} />);
    expect(container.querySelector(".viz-pins")!.hasAttribute("data-on-end")).toBe(true);
    expect([...container.querySelectorAll<HTMLElement>(".viz-pin-name")].map((n) => [n.textContent, n.style.gridRow])).toEqual([["Ground", "1 / 2"], ["+12V", "2 / 3"], ["Speed", "3 / 4"], ["PWM", "4 / 5"]]);
  });
});

describe("ports in an answer", () => {
  it("says maybe for each DisplayPort and names the screen on HDMI", async () => {
    await openAsk();
    const body = await ask("Which port is my monitor in?"), rows = within(within(body).getByRole("figure")).getAllByRole("listitem");
    expect(rows.map((r) => [r.textContent, r.hasAttribute("data-pick")])).toEqual([["DisplayPort 1Maybe here", true], ["DisplayPort 2Maybe here", true], ["DisplayPort 3Maybe here", true], ["HDMIDell P2422H", false]]);
    within(body).getByText("Windows doesn't say which DisplayPort LG 27GP850 is in.");
  }, 20000);

  it("says nothing of a port Rig can't see into, and counts ports of one kind", async () => {
    render(<Ports v={await build<PortsVisual>({ what: "ports", of: "back" })} />);
    const rows = screen.getAllByRole("listitem").map((r) => r.textContent);
    expect(rows.slice(0, 4)).toEqual(["HDMIFree", "DisplayPortFree", "USB-C 20Gbps", "USB 10Gbps ×3"]);
  });
});

describe("a manual's page in an answer", () => {
  const Q = "Show me the page in my manual about the front panel";
  it("draws the page with the name ringed, and opens the manual there", async () => {
    await openAsk();
    const body = await ask(Q), page = await within(body).findByRole("button", { name: "Open the manual at page 9" });
    await waitFor(() => expect(page.getAttribute("data-state")).toBe("drawn"));
    expect(pdf.drawn[0].page).toBe(9);
    expect(pdf.looked[0]).toBe("F_PANEL");
    expect(page.querySelector(".viz-page-ring")).toBeTruthy();
    await waitFor(() => expect(pdf.closed).toBeGreaterThan(0));
    fireEvent.click(page);
    const viewer = within(await screen.findByRole("dialog", { name: /MAG B650/ }));
    expect((viewer.getByLabelText("Page number") as HTMLInputElement).value).toBe("9");
    // The viewer keeps the PDF on this device, in its own time.
    await waitFor(async () => expect(await hasCopy(BOARD_MANUAL)).toBe(true));
  }, 20000);

  it("says so when the PDF isn't on this device, and downloads nothing to draw it", async () => {
    const client = new DemoClient(), file = vi.spyOn(client, "manualFile");
    client.manualAtHand = async () => null;
    await openAsk(client);
    const body = await ask(Q);
    await within(body).findByText(/PDF isn't on this device yet/, {}, { timeout: 5000 });
    within(body).getByRole("button", { name: "Open the manual" });
    expect(file).not.toHaveBeenCalled();
  }, 20000);

  it("says so when the page can't be drawn", async () => {
    pdf.fail = true;
    await openAsk();
    await within(await ask(Q)).findByText("Rig couldn't draw page 9 here. Open the manual to see it.");
  }, 20000);

  it("opens a saved one again", async () => {
    const store = kvChats(memoryKV()), at = new Date().toISOString(), client = new DemoClient();
    client.chatStore = store;
    const messages = [{ id: "1", from: "you", text: "Show it", at }, { id: "2", from: "claude", text: "Here it is.", at, visuals: [{ at: 0, visual: { kind: "page", title: "Motherboard manual", manualId: "demo-manual-1", page: 4 } }] }] as unknown as ChatMessage[];
    await store.save({ id: "old", machineId: "demo-atlas", title: "The layout page", startedAt: at, updatedAt: at, messages });
    await openAsk(client);
    fireEvent.click(screen.getByRole("button", { name: /^(Past chats|See all)$/ }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Past chats" })).getByText("The layout page"));
    const page = await screen.findByRole("button", { name: "Open the manual at page 4" });
    await waitFor(() => expect(page.getAttribute("data-state")).toBe("drawn"));
    expect(page.querySelector(".viz-page-ring")).toBeNull();
  }, 20000);
});

describe("where a page sits in its frame", () => {
  it("fits a whole page in, in the middle", () => {
    const s = sheetFor(640, 460, 1.414, null);
    expect(s.h).toBeCloseTo(460);
    expect(s.x).toBeCloseTo((s.w - 640) / 2);
    expect(s.y).toBeCloseTo(0);
  });
  it("keeps a page's whole width, and shows what comes under the name", () => {
    const ring = { x: 0.45, y: 0.4, w: 0.1, h: 0.02 }, s = sheetFor(600, 480, 1.414, ring);
    expect(s).toMatchObject({ w: 600, x: 0 });
    expect((ring.y + ring.h / 2) * s.h - s.y).toBeCloseTo(120);
    expect(sheetFor(600, 480, 1.414, { ...ring, y: 0.01 }).y).toBe(0);
    expect(sheetFor(600, 480, 1.414, { ...ring, y: 0.9 }).y).toBeCloseTo(600 * 1.414 - 480);
    expect(sheetFor(280, 396, 1.414, ring).y).toBeCloseTo(0, 0);
  });
});

describe("finding a name on a page", () => {
  const piece = (str: string, x: number, y: number, more = {}) => ({ str, width: str.length * 6, height: 10, transform: [10, 0, 0, 10, x, y], ...more });
  const share = (x: number, y: number): [number, number] => [x / 600, 1 - y / 800];
  it("rings the label on the drawing rather than the same name in a sentence", () => {
    const r = ringFor([piece("Plug it into CPU_FAN first.", 50, 700), piece("CPU_FAN", 300, 400)], "CPU_FAN", share)!;
    expect(r.x).toBeCloseTo(0.5);
    expect(r.w).toBeCloseTo(0.07);
    expect(r.y + r.h / 2).toBeCloseTo(0.5, 1);
  });
  it("rings only the name inside a sentence, one cut in two, and one on end", () => {
    // Where Helvetica puts it. Its letters aren't all as wide, and a ring placed as if they were cuts the first one off.
    const { x, w } = ringFor([piece("Use (F_PANEL) here", 0, 400)], "F_PANEL", share)!;
    expect(Math.abs(x * 600 - 27.3)).toBeLessThan(1);
    expect(Math.abs((x + w) * 600 - 78.2)).toBeLessThan(1);
    expect(ringFor([piece("POWER", 60, 400), piece("SW", 96, 400)], "POWER SW", share)!.w).toBeCloseTo(48 / 600);
    const up = ringFor([piece("M2_1", 300, 400, { transform: [0, 10, -10, 0, 300, 400] })], "M2_1", share)!;
    expect(up.h).toBeCloseTo(24 / 800);
  });
  it("finds nothing when it's only part of another name", () => {
    expect(ringFor([piece("M2_10", 0, 400)], "M2_1", share)).toBeNull();
  });
});
