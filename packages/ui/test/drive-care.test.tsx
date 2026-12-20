// Check and tidy, on each drive's row of the storage map: how Windows looks after the drive, an error scan and an
// optimize, each on Rig's own card, and TRIM turned back on where it's off.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { computed } from "./cascade";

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

/** The status chips of a drive's area, as a person sees them: their words and whether each is fine, needs a look or is unknown. */
const chips = (where: ReturnType<typeof within>) =>
  [...where.getByRole("group", { name: /^How Windows looks after/ }).children]
    .map((c) => `${c.querySelector("[aria-hidden]")!.textContent} (${c.className.replace("chip ", "")})`);

const glanceOf = (region: HTMLElement, dt: string) => within(region).getByText(dt, { selector: "dt" }).nextElementSibling!.textContent;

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
  it("shows on each drive how Windows looks after it as status chips, with TRIM only on the SSD, and offers a scan and an optimize", async () => {
    await openStorage();
    const ssd = await area("Samsung 990 PRO 2 TB");
    await ssd.findByRole("group", { name: /^How Windows looks after/ }, { timeout: 4000 });
    expect(chips(ssd)).toEqual(["TRIM on (ok)", "Optimized 3 days ago (ok)", "Weekly optimize on (ok)"]);
    // The longer sentence stays for a screen reader and on hover.
    expect(ssd.getByText("TRIM is on: Windows tells this SSD which space is free, so it stays fast.")).toBeTruthy();
    expect(ssd.getByRole("button", { name: "Scan for errors" })).toBeTruthy();
    expect(ssd.getByRole("button", { name: "Optimize" })).toBeTruthy();
    // Neither is the area's main action: they're Rig's plain text buttons, each with its icon.
    for (const name of ["Scan for errors", "Optimize"]) {
      const b = ssd.getByRole("button", { name });
      expect(b.className).toBe("btn sm");
      expect(b.querySelector("svg")).toBeTruthy();
    }
    const hdd = await area("Seagate BarraCuda 4 TB");
    await hdd.findByRole("group", { name: /^How Windows looks after/ }, { timeout: 4000 });
    // Past a week it says the day.
    expect(chips(hdd)).toEqual([expect.stringMatching(/^Optimized [A-Z][a-z]{2} \d{1,2}(, \d{4})? \(ok\)$/), "Weekly optimize on (ok)"]);
    expect(hdd.queryByText(/TRIM/)).toBeNull();
  }, 20_000);

  it("scans for errors on a low-risk card that shows the health now as a fact and changes nothing, then says what it found", async () => {
    const client = await openStorage();
    const before = (await client.changes("demo-atlas")).length;
    const hdd = await area("Seagate BarraCuda 4 TB");
    fireEvent.click(hdd.getByRole("button", { name: "Scan for errors" }));
    const region = await screen.findByRole("region", { name: "Scan D: for errors" }, { timeout: 4000 });
    const card = within(region);
    expect(await card.findByText("Nothing to undo: your files don't change.", {}, { timeout: 4000 })).toBeTruthy();
    // Low risk, not the amber chip riskier changes get.
    expect(card.getByText("Low risk").className).toBe("chip ok");
    expect(card.queryByText("Check first")).toBeNull();
    // The health is read now, and shown as a fact; what changes is nothing, with no value struck through.
    expect(card.getByText("Health now").parentElement!.textContent).toBe("Health now Healthy");
    expect(card.getByText("Healthy").className).toBe("chip ok");
    expect(glanceOf(region, "What changes")).toContain("Nothing. Windows only looks.");
    expect(region.querySelector(".cc-before")).toBeNull();
    expect(region.textContent).not.toMatch(/→|What the scan finds|::/);
    // Reading first changed nothing.
    expect(await client.changes("demo-atlas")).toHaveLength(before);
    await apply(card);
    // Once it ran, the card leads with what the scan found, in amber, and the fix as steps; nothing reads as changed.
    const found = await hdd.findByText("Windows found errors on D:", {}, { timeout: 4000 });
    expect(found.closest(".cc-found")!.className).toBe("cc-found warn");
    const done = within(hdd.getByRole("region", { name: "Scan D: for errors" }));
    expect(done.getByText("Needs a fix").className).toBe("chip warn");
    expect(done.queryByText("Applied")).toBeNull();
    expect(done.queryByText(/Rig read it back|What changed/)).toBeNull();
    expect(hdd.getByRole("region", { name: "Scan D: for errors" }).textContent).not.toMatch(/Healthy|→|::/);
    const fix = within(hdd.getByRole("list", { name: "How to fix D:" }));
    expect(fix.getByText("Type chkdsk D: /spotfix and press Enter.")).toBeTruthy();
    expect(hdd.queryByRole("button", { name: /Undo/ })).toBeNull();
    const made = await client.changes("demo-atlas");
    expect(made).toHaveLength(before + 1);
    expect(made[0]).toMatchObject({ title: "Scan D: for errors", by: "you", status: "applied" });
  }, 20_000);

  it("says in green when a scan finds nothing wrong", async () => {
    await openStorage();
    const ssd = await area("Samsung 990 PRO 2 TB");
    fireEvent.click(ssd.getByRole("button", { name: "Scan for errors" }));
    await apply(within(await screen.findByRole("region", { name: "Scan C: for errors" }, { timeout: 4000 })));
    const found = await ssd.findByText("No errors found on C:", {}, { timeout: 4000 });
    expect(found.closest(".cc-found")!.className).toBe("cc-found ok");
    expect(within(ssd.getByRole("region", { name: "Scan C: for errors" })).getByText("No errors").className).toBe("chip ok");
  }, 20_000);

  it("lays the card out across the drive row: no box of its own, and its columns stacked as label and value", async () => {
    await openStorage();
    const hdd = await area("Seagate BarraCuda 4 TB");
    fireEvent.click(hdd.getByRole("button", { name: "Optimize" }));
    const region = await screen.findByRole("region", { name: "Optimize D: (defragment)" }, { timeout: 4000 });
    await within(region).findByText("Nothing to undo: your files don't change.", {}, { timeout: 4000 });
    expect(computed(region, "box-shadow")).toBe("none");
    expect(computed(region, "padding-left")).toBe("0");
    const glance = region.querySelector(".cc-glance")!;
    expect(computed(glance, "grid-template-columns")).toBe("minmax(0, 1fr)");
    expect(computed(glance.firstElementChild!, "grid-template-columns")).toBe("7.5rem minmax(0, 1fr)");
    // The drive is on the card's Drive line, so the value's own label has one colon.
    expect(within(region).getByRole("list", { name: "What changes" }).textContent).toBe("Fragmented:14%→ changed to Less");
    expect(region.textContent).not.toMatch(/::/);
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
    await waitFor(() => expect(chips(ssd)).toEqual(["TRIM on (ok)", "Optimized today (ok)", "Weekly optimize on (ok)"]), { timeout: 4000 });
  }, 20_000);

  it("marks TRIM off in amber with the area's one main action, opens the recipe's card with its value now, and says it's on once applied", async () => {
    localStorage.setItem("rig.pc", "demo-comet");
    const client = await openStorage();
    const off = await screen.findByText("Windows isn't telling this SSD which space is free, so it slows down as it fills.", {}, { timeout: 4000 });
    const where = within(off.closest("section")!);
    expect(chips(where)[0]).toBe("TRIM off (warn)");
    const turn = within(off.parentElement!).getByRole("button", { name: "Turn TRIM back on…" });
    expect(turn.className).toBe("btn primary sm");
    fireEvent.click(turn);
    const region = await screen.findByRole("region", { name: "TRIM for SSDs" });
    await waitFor(() => expect(region.querySelector(".cc-row-change")!.textContent).toBe("Now: Off → , after: On"));
    expect(within(region).getByText("Takes effect after a restart")).toBeTruthy();
    const on = within(region).getByRole("button", { name: "Turn on" }) as HTMLButtonElement;
    await waitFor(() => expect(on.disabled).toBe(false));
    fireEvent.click(on);
    await waitFor(() => expect(chips(where)[0]).toBe("TRIM on (ok)"), { timeout: 4000 });
    expect(screen.queryByText(/^Windows isn't telling this SSD/)).toBeNull();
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
