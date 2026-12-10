// With several drives, the Storage row in My PC's parts list says how many more there are, so they aren't missed.
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import atlas from "../../core/src/demo/fixtures/atlas.inventory.json";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => {
  location.hash = "pc";
  localStorage.clear();
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("min-width: 1101px"), media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("My PC's parts list", { timeout: 25000 }, () => {
  it("names the main drive and counts the others on the Storage row", async () => {
    render(<RigApp client={new DemoClient()} />);
    const row = await screen.findByRole("button", { name: /^Storage/ }, { timeout: 10000 });
    const drives = atlas.disks.length;
    expect(drives).toBeGreaterThan(1);
    expect(row.querySelector(".pn")?.textContent).toMatch(new RegExp(` and ${drives - 1} more$`));
  });

  // A long model name was cut with "…" at its end, and the end was the count: the words added so a drive isn't missed.
  it("keeps the count of other drives whole, as words of their own after the model name", async () => {
    render(<RigApp client={new DemoClient()} />);
    const row = within(await screen.findByRole("button", { name: /^Storage/ }, { timeout: 10000 }));
    const count = row.getByText(`and ${atlas.disks.length - 1} more`);
    expect(count.previousElementSibling?.textContent).toBe("Samsung SSD 990 PRO 2TB");
  });
});
