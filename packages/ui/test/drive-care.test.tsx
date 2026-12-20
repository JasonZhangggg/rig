// Check and tidy, on each drive's row of the storage map: how Windows looks after the drive, an error scan and an
// optimize, each on Rig's own card, and TRIM turned back on where it's off.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function openStorage(client = new DemoClient()) {
  location.hash = "pc";
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  fireEvent.click(await screen.findByRole("button", { name: /Storage/ }));
  return client;
}

const area = async (model: string) => within(await screen.findByRole("region", { name: `Check and tidy ${model}` }, { timeout: 4000 }));

/** Opens Show what runs, waits for Apply to wake up, and presses it. */
async function apply(where: ReturnType<typeof within>) {
  fireEvent.click(await where.findByRole("button", { name: "Show what runs" }, { timeout: 4000 }));
  const go = where.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
  await waitFor(() => expect(go.disabled).toBe(false));
  fireEvent.click(go);
}

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; });

describe("Check and tidy", () => {
  it("says on each drive how Windows looks after it, with TRIM only on the SSD, and offers a scan and an optimize", async () => {
    await openStorage();
    const ssd = await area("Samsung 990 PRO 2 TB");
    expect(await ssd.findByText("TRIM is on: Windows tells this SSD which space is free, so it stays fast.")).toBeTruthy();
    expect(ssd.getByText("Last optimized 3 days ago. Windows optimizes it every week.")).toBeTruthy();
    expect(ssd.getByRole("button", { name: "Scan for errors" })).toBeTruthy();
    expect(ssd.getByRole("button", { name: "Optimize" })).toBeTruthy();
    const hdd = await area("Seagate BarraCuda 4 TB");
    // Past a week it says the day.
    expect(await hdd.findByText(/^Last optimized on [A-Z][a-z]{2} \d{1,2}(, \d{4})?\. Windows optimizes it every week\.$/)).toBeTruthy();
    expect(hdd.queryByText(/TRIM/)).toBeNull();
  }, 20_000);

  it("scans for errors on a card that says it changes nothing, then gives the fix as steps without running it", async () => {
    const client = await openStorage();
    const before = (await client.changes("demo-atlas")).length;
    const hdd = await area("Seagate BarraCuda 4 TB");
    fireEvent.click(hdd.getByRole("button", { name: "Scan for errors" }));
    const card = within(await screen.findByRole("region", { name: "Scan D: for errors" }, { timeout: 4000 }));
    expect(await card.findByText("Nothing to undo: it changes none of your files.", {}, { timeout: 4000 })).toBeTruthy();
    expect(card.getByText(/Changes nothing: Windows only looks for errors/)).toBeTruthy();
    // Reading first changed nothing.
    expect(await client.changes("demo-atlas")).toHaveLength(before);
    await apply(card);
    // Once it ran, the card shows what happened in place of the buttons.
    expect(await hdd.findByText("Windows found errors on D:.", {}, { timeout: 4000 })).toBeTruthy();
    const fix = within(hdd.getByRole("list", { name: "How to fix D:" }));
    expect(fix.getByText("Type chkdsk D: /spotfix and press Enter.")).toBeTruthy();
    expect(hdd.queryByRole("button", { name: /Undo/ })).toBeNull();
    const made = await client.changes("demo-atlas");
    expect(made).toHaveLength(before + 1);
    expect(made[0]).toMatchObject({ title: "Scan D: for errors", by: "you", status: "applied" });
  }, 20_000);

  it("optimizes a hard drive by defragmenting, after showing Windows' own analysis, and an SSD by retrim", async () => {
    await openStorage();
    const hdd = await area("Seagate BarraCuda 4 TB");
    fireEvent.click(hdd.getByRole("button", { name: "Optimize" }));
    expect(hdd.getByText("It's a hard drive, so Rig defragments it, after Windows checks how fragmented it is.")).toBeTruthy();
    expect(await hdd.findByText("Windows checked D: and suggests optimizing it: 14% of it is in pieces.", {}, { timeout: 4000 })).toBeTruthy();
    const ssd = await area("Samsung 990 PRO 2 TB");
    fireEvent.click(ssd.getByRole("button", { name: "Optimize" }));
    expect(ssd.getByText(/^It's an SSD, so Rig retrims it/)).toBeTruthy();
    const card = within(await screen.findByRole("region", { name: "Optimize C: (retrim)" }, { timeout: 4000 }));
    await apply(card);
    expect(await ssd.findByText("Windows retrimmed C:, so the SSD knows which space is free.", {}, { timeout: 4000 })).toBeTruthy();
    // The row reads Windows' log again, and says it was optimized just now.
    expect(await ssd.findByText("Last optimized today. Windows optimizes it every week.", {}, { timeout: 4000 })).toBeTruthy();
  }, 20_000);

  it("offers TRIM back where it's off, on the recipe's card with its value now, and says it's on once applied", async () => {
    localStorage.setItem("rig.pc", "demo-comet");
    const client = await openStorage();
    const off = await screen.findByText("TRIM is off: Windows isn't telling this SSD which space is free, so it slows down as it fills.", {}, { timeout: 4000 });
    fireEvent.click(within(off.closest("p")!).getByRole("button", { name: "Turn TRIM back on…" }));
    const region = await screen.findByRole("region", { name: "TRIM for SSDs" });
    await waitFor(() => expect(region.querySelector(".cc-row-change")!.textContent).toBe("Now: Off → , after: On"));
    expect(within(region).getByText("Takes effect after a restart")).toBeTruthy();
    const on = within(region).getByRole("button", { name: "Turn on" }) as HTMLButtonElement;
    await waitFor(() => expect(on.disabled).toBe(false));
    fireEvent.click(on);
    expect(await screen.findByText("TRIM is on: Windows tells this SSD which space is free, so it stays fast.", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByText(/^TRIM is off/)).toBeNull();
    expect((await client.changes("demo-comet"))[0]).toMatchObject({ by: "you", status: "applied" });
  }, 20_000);

  it("isn't shown where drives can't be checked from, like the website", async () => {
    const client = new DemoClient();
    (client as { driveCare?: unknown }).driveCare = undefined;
    await openStorage(client);
    await screen.findByRole("list", { name: "Drives" });
    expect(screen.queryByRole("region", { name: /^Check and tidy/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Scan for errors" })).toBeNull();
  }, 20_000);
});
