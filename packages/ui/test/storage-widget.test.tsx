// Home's Storage card: a line per drive with what's free on it, its name a way to the drives, and Free up space.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { KIND_ORDER } = await import("../src/pages/overview/layout");

describe("Storage on Home", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("lists each drive on its own line, with what's free on it, when the PC has more than one", async () => {
    localStorage.setItem("rig.dashboard.v1:demo", JSON.stringify({
      v: 1,
      widgets: [{ kind: "storage", style: "bar", opts: { list: true } }, ...KIND_ORDER.filter((k) => k !== "storage").map((kind) => ({ kind, hidden: true }))]
        .map((w) => ({ id: w.kind, size: "l", hidden: false, ...w })),
    }));
    render(<RigApp client={new DemoClient()} />);
    let rows: Element[] = [];
    await waitFor(() => { rows = [...document.querySelectorAll(".f-store-list > li.drive")]; expect(rows.length).toBe(2); });
    expect(rows[0].textContent).toMatch(/^C: Samsung 990 PRO 2 TB[\d.]+ [GT]B free$/);
    expect(rows[1].textContent).toMatch(/Seagate BarraCuda 4 TB[\d.]+ [GT]B free$/);
    expect(document.querySelectorAll(".f-store-list .f-store-mini")).toHaveLength(2);
    // Each drive's bar is how full Windows says it is: what's used of what its volumes hold, both in the same units.
    const drives = (await new DemoClient().machines())[0].drives!.filter((d) => d.model !== "Other drives");
    const widths = [...document.querySelectorAll<HTMLElement>(".f-store-list .f-store-mini > i")].map((i) => i.style.width);
    expect(widths).toEqual(drives.map((d) => `${Math.round((d.usedGb! / (d.usedGb! + d.freeGb!)) * 100)}%`));
    // One figure for both drives says it's for both: "50% used" beside a nearly full C: read as C:'s.
    expect(document.querySelector(".f-store .pl-figure")!.textContent).toMatch(/^\d+%Used, all drives$/);
    // The heading says what's free across every drive, not only their total size.
    expect(document.querySelector(".f-store .pl-head")!.textContent).toMatch(/^Storage[\d.]+ [GT]B free of [\d.]+ [GT]B/);
  });

  // Only the thin bar opened Storage: the card's name and what's free did nothing.
  it("opens the drives from its name, and what's safe to clear from Free up space", async () => {
    render(<RigApp client={new DemoClient()} />);
    const card = within((await screen.findByRole("link", { name: "Storage" })).closest("section")!);
    expect(card.getByRole("link", { name: "Storage" }).getAttribute("href")).toBe("#pc/ssd");
    // Wait for the PC to settle: a click while it's still arriving can be undone as the 3D view catches up.
    await screen.findByText(/One more thing needs a look/);
    fireEvent.click(card.getByRole("button", { name: "Free up space" }));
    expect(await screen.findByRole("dialog", { name: "Clear leftovers" }, { timeout: 10_000 })).toBeTruthy();
    expect(location.hash).toBe("#pc/ssd");
  }, 15_000);
});
