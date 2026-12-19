// The memory page: each stick in its slot with the speed it runs at against its kit's, and its rated latency.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
type DemoPCs = { pcs: Record<string, { inv: { memory: { modules: { speedMhz?: number; partNumber?: string }[] } } }> };

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function openMemory(mts?: number, parts?: string[]) {
  location.hash = "pc";
  const client = new DemoClient();
  if (mts) (client as unknown as DemoPCs).pcs["demo-atlas"].inv.memory.modules.forEach((m) => { m.speedMhz = mts; });
  if (parts) (client as unknown as DemoPCs).pcs["demo-atlas"].inv.memory.modules.forEach((m, i) => { m.partNumber = parts[i]; });
  render(<RigApp client={client} />);
  fireEvent.click(await screen.findByRole("button", { name: /^Memory/ }, { timeout: 10000 }));
  return screen.findByRole("list", { name: "Memory sticks" }, { timeout: 10000 });
}
const lines = (list: HTMLElement) => within(list).getAllByRole("listitem").map((li) => li.textContent);

describe("The memory page", { timeout: 15000 }, () => {
  it("puts each stick in its slot with its speed, its kit's speed and its latency", async () => {
    const list = await openMemory();
    expect(lines(list)).toEqual(["A216 GB Corsair, 6000 MT/s, its full speed, CL30", "B216 GB Corsair, 6000 MT/s, its full speed, CL30"]);
    expect(screen.getByText(/^CL30 is how many clock ticks the memory waits before it answers/)).toBeTruthy();
    expect(screen.queryByText(/^Runs at/)).toBeNull();
  });

  it("gives the kit's part number once in the table, and each stick's where they differ", async () => {
    await openMemory();
    const table = within(screen.getByRole("list", { name: "Memory" }));
    expect(table.getByText("Part number").closest("li")?.textContent).toContain("CMK32GX5M2B6000C30");
    cleanup();
    const list = await openMemory(undefined, ["CMK32GX5M2B6000C30", "CMK32GX5M2B6000C36"]);
    expect(lines(list)).toEqual(["A216 GB Corsair, 6000 MT/s, its full speed, CL30, part CMK32GX5M2B6000C30", "B216 GB Corsair, 6000 MT/s, its full speed, CL36, part CMK32GX5M2B6000C36"]);
  });

  it("doesn't call a stick a little under its kit's speed its full speed", async () => {
    const list = await openMemory(5600);
    expect(lines(list)[0]).toBe("A216 GB Corsair, 5600 of 6000 MT/s, CL30");
    // Close enough that no warning is raised.
    expect(within(list).getAllByRole("listitem")[0].classList.contains("is-slow")).toBe(false);
  });

  it("marks sticks running below their kit's speed and says how to run them at full speed", async () => {
    const list = await openMemory(4800);
    expect(lines(list)[0]).toBe("A216 GB Corsair, 4800 of 6000 MT/s, CL30");
    expect(within(list).getAllByRole("listitem")[0].classList.contains("is-slow")).toBe(true);
    expect(screen.getByText("Runs at 4800 MT/s.").closest("li")?.textContent).toMatch(/Turning on EXPO in the BIOS lets it run at full speed\.$/);
  });
});
