// My PC's meters, ribbon, drive blocks and upgrade meters each answer a hover with a small card: what the mark is and its value.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PC } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { openSheet } = await import("./storage-sheet");

const card = () => document.querySelector(".tip")?.textContent ?? null;
/** The card a mark shows on hover; the card closes again (a scroll closes it) so the next mark's is read fresh. */
const hover = async (el: Element, keep = false) => {
  fireEvent.pointerEnter(el);
  await waitFor(() => expect(card()).not.toBeNull());
  const text = card()!;
  if (!keep) { fireEvent.scroll(window); await waitFor(() => expect(card()).toBeNull()); }
  return text;
};

/** A PC as an older helper reports it: no drive map, and a power supply that reads its temperature against a limit. */
function olderHelper() {
  const client = new DemoClient() as unknown as { view: (id: string) => PC };
  const view = client.view.bind(client);
  client.view = (id) => {
    const pc = view(id);
    return { ...pc, units: undefined, drives: undefined, parts: { ...pc.parts, psu: { ...pc.parts!.psu, temp: 52, limit: 70 } } };
  };
  return client as unknown as DemoClient;
}

async function show(route: string, pc?: string, client = new DemoClient()) {
  if (pc) localStorage.setItem("rig.pc", pc);
  location.hash = route;
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
}
const openPart = async (name: RegExp, tab?: string) => {
  fireEvent.click(await screen.findByRole("button", { name }, { timeout: 10000 }));
  if (tab) fireEvent.click(await screen.findByRole("tab", { name: tab }));
};

beforeEach(() => {
  location.hash = ""; localStorage.clear(); window.scrollTo = () => {};
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 10, 26, 10, 0));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("hover cards on My PC", { timeout: 40000 }, () => {
  it("names each stretch of the temperature ribbon and its degrees", async () => {
    await show("pc");
    await openPart(/^Graphics card/, "Sensors");
    const box = await screen.findByRole("region", { name: "Temperature" }, { timeout: 25000 });
    const ribbon = within(box).getByRole("img");
    expect(await hover(ribbon.querySelector(".trange-band.busy")!)).toMatch(/^Usual in games\d+ to \d+°C$/);
    expect(await hover(ribbon.querySelector(".trange-band.rest")!)).toMatch(/^Usual at rest\d+ to \d+°C$/);
    expect(await hover(ribbon.querySelector(".trange-peak")!)).toBe("YesterdayHottest this week89°C");
    expect(await hover(ribbon.querySelector(".trange-past")!)).toBe("Limit90°CThe hottest it's made to run.");
    expect(await hover(ribbon.querySelector(".trange-mark")!)).toMatch(/^Now\d+°C$/);
    expect(await hover(within(ribbon).getByText("Cool"))).toMatch(/^CoolUnder \d+°C$/);
    expect(await hover(within(ribbon).getByText("Near the limit"))).toMatch(/^Near the limit\d+ to 90°C$/);
  });

  it("says the load with what it means, in the page's sentence", async () => {
    await show("pc");
    await openPart(/^Graphics card/);
    const lede = await waitFor(() => { const l = document.querySelector(".part-lede .lede"); expect(l).toBeTruthy(); return l!; });
    expect(lede.textContent).toMatch(/(mostly resting|light work|busy|working flat out) at \d+% load/);
  });

  it("gives each share of a drive its size and share, and the free space its own", async () => {
    await show("pc");
    await openPart(/^Storage/);
    const open = async (name: RegExp) => { if (screen.queryByRole("dialog")) fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }); await openSheet(name); };
    await open(/BarraCuda/);
    const hdd = await screen.findByRole("img", { name: /^Seagate BarraCuda 4 TB: Games/ });
    expect(await hover(hdd.querySelector("i")!)).toBe("GamesSize1.7 TBShare46%");
    await open(/990 PRO/);
    const ssd = await screen.findByRole("img", { name: /^Samsung 990 PRO 2 TB: / });
    expect(await hover(ssd.querySelector("i:last-child")!)).toMatch(/^FreeSize726 GBShare\d+%$/);
  });

  it("counts the memory slots on the Upgrade tab, the pointed-at kind first", async () => {
    await show("pc");
    await openPart(/^Memory/, "Upgrade");
    const slots = await screen.findByRole("img", { name: "2 of 4 slots used" });
    const cells = slots.querySelectorAll("i");
    expect(await hover(cells[0])).toBe("Slot 1 of 4In use2Free2");
    expect(await hover(cells[3], true)).toBe("Slot 4 of 4In use2Free2");
    expect(document.querySelector(".tip-row.on")!.textContent).toBe("Free2");
  });

  it("splits the storage bar on the Upgrade tab into used and free", async () => {
    await show("pc");
    await openPart(/^Storage/, "Upgrade");
    const bar = await screen.findByRole("img", { name: /^\d+% used$/ });
    expect(await hover(bar.parentElement!)).toMatch(/^StorageUsed(\d+)%Free\d+%$/);
  });

  it("reads the price line week by week with the arrow keys", async () => {
    await show("upgrades");
    fireEvent.click(await within(screen.getByRole("navigation", { name: "Kinds of part" })).findByRole("button", { name: /Memory/ }));
    const kit = screen.getAllByRole("button", { name: /Corsair Vengeance 32 GB/ })[0].closest("li")!;
    fireEvent.click(within(kit).getByRole("button", { expanded: false }));
    const line = within(kit).getByRole("img", { name: /Lowest price over 12 weeks/ });
    // The keys reach the line once it's focused, as from Tab. Escape then folds the part and takes the card with it.
    act(() => line.focus());
    fireEvent.keyDown(line, { key: "End" });
    await waitFor(() => expect(card()).toMatch(/^This weekBest price\$\d+(\.\d\d)?/));
    fireEvent.keyDown(line, { key: "Home" });
    expect(card()).toMatch(/^11 weeks agoBest price\$\d+(\.\d\d)?(Lowest in 12 weeks)?$/);
    fireEvent.keyDown(line, { key: "ArrowRight" });
    expect(card()).toMatch(/^10 weeks ago/);
    fireEvent.keyDown(line, { key: "Escape" });
    expect(card()).toBeNull();
  });

  it("says a laptop's charge in the page's sentence", async () => {
    await show("pc", "demo-pebble");
    await openPart(/^Battery/);
    const lede = await waitFor(() => { const l = document.querySelector(".part-lede .lede"); expect(l).toBeTruthy(); return l!; });
    expect(lede.textContent).toMatch(/^58% charged\./);
  });

  it("says a temperature against its limit, and reads each share of the space bar, from an older helper", async () => {
    await show("pc", undefined, olderHelper());
    await openPart(/^Power supply/);
    const lede = await waitFor(() => { const l = document.querySelector(".part-lede .lede"); expect(l).toBeTruthy(); return l!; });
    expect(lede.textContent).toBe("52°C now, 18° under its 70°C limit.");
    cleanup();
    await show("pc", undefined, olderHelper());
    await openPart(/^Storage/);
    const free = (await screen.findByText("Space")).closest(".space")!.querySelector(".space-bar .free")!;
    expect(await hover(free)).toMatch(/^FreeSize\d+(\.\d)? (GB|TB)Share\d+%$/);
  });
});
