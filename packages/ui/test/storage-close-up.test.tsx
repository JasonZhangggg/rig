// The Storage page: each drive now, in its place, with its temperature, life left and link, and its name opening it in the map below.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
type Link = { lanes: number; maxLanes: number; gen?: number; maxGen?: number };
type DemoPCs = { pcs: Record<string, { inv: { disks: { link?: Link }[] } }> };

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function openStorage(link?: Link, pc?: string) {
  location.hash = "pc";
  if (pc) localStorage.setItem("rig.pc", pc);
  const client = new DemoClient();
  if (link) (client as unknown as DemoPCs).pcs["demo-atlas"].inv.disks[0].link = link;
  render(<RigApp client={client} />);
  fireEvent.click(await screen.findByRole("button", { name: /^Storage/ }, { timeout: 10000 }));
  return screen.findByRole("region", { name: "Drives now" }, { timeout: 10000 });
}
const lines = (el: HTMLElement) => within(el).getAllByRole("listitem").map((li) => li.textContent);

describe("The Storage page's drives now", { timeout: 15000 }, () => {
  it("puts each drive in its place with its temperature, life left and link, and says nothing more when all is well", async () => {
    const now = await openStorage();
    const [ssd, hdd] = lines(now);
    expect(ssd).toMatch(/^M2_1990 PRO 2 TB, \d+°C, 98% life left, PCIe 4\.0 x4$/);
    expect(hdd).toMatch(/^Bay4 TB hard drive/);
    expect(now.querySelector(".bu-checks")).toBeNull();
  });

  it("opens a drive in the storage map from its name", async () => {
    const now = await openStorage();
    const row = document.getElementById("sm-drive-0")!;
    const more = within(row).getByRole("button", { name: "What's on it" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(within(now).getByRole("button", { name: "Show 990 PRO 2 TB in the list below" }));
    expect(within(row).getByRole("button", { name: "Hide what's on it" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("marks a drive on a slower link than it can use, and says why", async () => {
    const now = await openStorage({ lanes: 4, maxLanes: 4, gen: 3, maxGen: 4 });
    const li = within(now).getAllByRole("listitem")[0];
    expect(li.textContent).toMatch(/PCIe 3\.0 of 4\.0 x4$/);
    expect(li.classList.contains("is-slow")).toBe(true);
    expect(within(now).getByText(/^990 PRO 2 TB runs at PCIe 3\.0, though it and its slot can run at PCIe 4\.0/)).toBeTruthy();
  });

  // A laptop has no board Rig knows, so it was given the slot name of a typical desktop board.
  it("names no slot on a laptop", async () => {
    const now = await openStorage(undefined, "demo-pebble");
    expect(lines(now)[0]).toMatch(/^PC SN560 1 TB, /);
    expect(within(now).queryByText(/M.2 slot/)).toBeNull();
  });
});
