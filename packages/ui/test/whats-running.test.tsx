// Performance's Apps: what each app uses this moment, a frozen app marked and first, and End this app, Lower priority and
// Restart File Explorer on Rig's own card; Slow or loud links the culprit to its row.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { openSlowLoud } from "./open-slow-loud";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function open(hash: string, client = new DemoClient()) {
  location.hash = hash;
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return client;
}

const appsList = async () => within(await screen.findByRole("list", { name: "Apps" }, { timeout: 4000 }));
/** The names of the rows in a list, in order. */
const names = (list: HTMLElement) => [...list.querySelectorAll(".rn-name b")].map((b) => b.textContent);
const row = (name: string) => screen.getByText(name, { selector: ".rn-name b" }).closest("li")!;

async function apply(where: ReturnType<typeof within>, label = "Apply") {
  const reveal = where.queryByRole("button", { name: "Show what runs" });
  if (reveal) fireEvent.click(reveal);
  const go = await where.findByRole("button", { name: label }, { timeout: 4000 }) as HTMLButtonElement;
  await waitFor(() => expect(go.disabled).toBe(false));
  fireEvent.click(go);
}

let pace = 1;
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); DemoClient.pace = pace; });

describe("Apps in Performance", () => {
  it("shows each app under the whole PC's totals, shaded by its share, the frozen one first and marked", async () => {
    await open("running");
    expect(within(screen.getByRole("navigation", { name: "Performance" })).getByRole("link", { name: /^Apps/ }).getAttribute("aria-current")).toBe("page");
    await appsList();
    expect(names(screen.getByRole("list", { name: "Apps" })).slice(0, 2)).toEqual(["Microsoft Excel", "HandBrake"]);
    const excel = row("Microsoft Excel");
    expect(within(excel).getByText("Not responding").className).toBe("chip bad");
    expect(excel.className).toContain("is-hung");
    // Each row has a figure for the processor, graphics, memory and the drives, shaded by its share of all there is.
    const hb = row("HandBrake"), cell = (name: RegExp | string) => within(hb).getByLabelText(name) as HTMLElement, share = (name: RegExp | string) => Number(cell(name).style.getPropertyValue("--share"));
    expect(cell(/^Drives \d+\.\d MB\/s$/)).toBeTruthy();
    expect(share(/^Processor \d+%$/)).toBeGreaterThan(share("Graphics 4%"));
    expect(cell(/^Memory 1\.\d GB$/)).toBeTruthy();
    // The whole PC heads each column, from the same read, and two thirds of the memory in use isn't a warning.
    const heads = within(screen.getByRole("group", { name: "Sort by" })).getAllByRole("button");
    expect(heads.map((h) => h.textContent)).toEqual([expect.stringMatching(/^\d+ ?% Processor$/), expect.stringMatching(/^\d+ ?% Graphics$/), expect.stringMatching(/^\d+\.\d ?GB Memory$/), expect.stringMatching(/^\d+\.\d ?MB\/s Drives$/)]);
    expect(document.querySelector(".rn-col .is-look")).toBeNull();
    expect(screen.getByText(/^Network ↓ \d+\.\d MB\/s, ↑ /)).toBeTruthy();
    // Windows' own processes are in the background list.
    expect(screen.getByRole("heading", { name: /^Background \(\d+\)$/ })).toBeTruthy();
  }, 20_000);

  it("sorts by the measure picked", async () => {
    await open("running");
    await appsList();
    fireEvent.click(screen.getByRole("button", { name: /Memory$/ }));
    expect(screen.getByRole("button", { name: /Memory$/ }).getAttribute("aria-pressed")).toBe("true");
    // The frozen app stays first; the rest by memory.
    expect(names(screen.getByRole("list", { name: "Apps" })).slice(0, 3)).toEqual(["Microsoft Excel", "Google Chrome", "HandBrake"]);
  }, 20_000);

  it("ends a frozen app on Rig's card, which says plainly what's lost and that there's no undo, then says it's gone", async () => {
    const client = await open("running");
    await appsList();
    fireEvent.click(within(row("Microsoft Excel")).getByRole("button", { expanded: false }));
    const excel = within(row("Microsoft Excel"));
    expect(excel.getByText(/^Windows says Microsoft Excel isn't responding\. It may come back by itself in a minute\. If it doesn't, end it\.$/)).toBeTruthy();
    expect(excel.getByText("Budget 2027.xlsx - Excel")).toBeTruthy();
    const end = excel.getByRole("button", { name: "End this app…" });
    expect(end.className).toBe("btn sm primary");
    fireEvent.click(end);
    const region = await screen.findByRole("region", { name: "End Excel" }, { timeout: 4000 });
    const card = within(region);
    expect(await card.findByText("Anything unsaved in it is lost, and Rig can't bring it back.", {}, { timeout: 4000 })).toBeTruthy();
    expect(card.getByText("No. Start it again from the Start menu. Anything unsaved is gone.")).toBeTruthy();
    // What closes with it, read now.
    expect(await card.findByText("Its window closes", {}, { timeout: 4000 })).toBeTruthy();
    expect(within(card.getByRole("list", { name: "Open windows" })).getByText("Budget 2027.xlsx - Excel")).toBeTruthy();
    expect(card.getByRole("list", { name: "What changes" }).textContent).toBe("State:Running→ changed to Ended");
    await apply(card);
    expect(await screen.findByText("Excel is closed. Rig checked: none of its processes are running.", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Undo/ })).toBeNull();
    // Its row stays while it's open, marked Ended, until the next read leaves it out.
    await waitFor(() => expect(within(row("Microsoft Excel")).getByText("Ended", { selector: ".chip" })).toBeTruthy(), { timeout: 4000 });
    // Once the next read leaves it out, the same row keeps the card's result: nothing is read or asked again.
    await new Promise((r) => setTimeout(r, 2300));
    expect(within(row("Microsoft Excel")).getByText("Excel is closed. Rig checked: none of its processes are running.")).toBeTruthy();
    expect(within(row("Microsoft Excel")).queryByRole("button", { name: "Show what runs" })).toBeNull();
    expect((await client.changes("demo-atlas"))[0]).toMatchObject({ title: "End Excel", by: "you", status: "applied" });
    fireEvent.click(within(row("Microsoft Excel")).getByRole("button", { expanded: true }));
    await waitFor(() => expect(screen.queryByText("Microsoft Excel", { selector: ".rn-name b" })).toBeNull(), { timeout: 4000 });
  }, 20_000);

  it("lowers an app's priority with Undo, marks the row, and offers Back to normal", async () => {
    await open("running");
    await appsList();
    fireEvent.click(within(row("HandBrake")).getByRole("button", { expanded: false }));
    fireEvent.click(within(row("HandBrake")).getByRole("button", { name: "Lower priority…" }));
    const region = await screen.findByRole("region", { name: "Lower HandBrake's priority" }, { timeout: 4000 });
    const card = within(region);
    await waitFor(() => expect(card.getByRole("list", { name: "What changes" }).textContent).toBe("Priority:Normal→ changed to Below normal"), { timeout: 4000 });
    await apply(card);
    expect(await screen.findByText(/^HandBrake runs at Below normal priority now/, {}, { timeout: 4000 })).toBeTruthy();
    await waitFor(() => expect(within(row("HandBrake")).getByText("Below normal priority")).toBeTruthy(), { timeout: 4000 });
    // The card it was lowered from stays open with its Undo; closed, the button offers the way back.
    fireEvent.click(within(row("HandBrake")).getByRole("button", { name: "Close" }));
    expect(within(row("HandBrake")).getByRole("button", { name: "Back to normal…" })).toBeTruthy();
  }, 20_000);

  it("offers only a restart for File Explorer, and leaves Windows' own processes and Rig alone with the reason", async () => {
    await open("running");
    await appsList();
    fireEvent.click(within(row("Windows Explorer")).getByRole("button", { expanded: false }));
    const ex = within(row("Windows Explorer"));
    expect(ex.getByRole("button", { name: "Restart File Explorer…" })).toBeTruthy();
    expect(ex.queryByRole("button", { name: "End this app…" })).toBeNull();
    fireEvent.click(within(row("Rig")).getByRole("button", { expanded: false }));
    expect(within(row("Rig")).getByText("This is Rig.")).toBeTruthy();
    expect(within(row("Rig")).queryByRole("button", { name: /End|Lower/ })).toBeNull();
    fireEvent.click(within(row("Client Server Runtime Process")).getByRole("button", { expanded: false }));
    expect(within(row("Client Server Runtime Process")).getByText("Part of Windows itself. Ending it can crash Windows or sign you out, so Rig leaves it alone.")).toBeTruthy();
    fireEvent.click(within(row("Service Host")).getByRole("button", { expanded: false }));
    expect(within(row("Service Host")).queryByRole("button", { name: /End|Lower/ })).toBeNull();
  }, 20_000);

  it("says it needs the Rig app on the PC where what's running can't be read, like the website", async () => {
    const client = new DemoClient();
    (client as { runningApps?: unknown }).runningApps = undefined;
    await open("running", client);
    expect(await screen.findByText("This shows what each app on Atlas is using now. It needs the Rig app open on Atlas.", {}, { timeout: 4000 })).toBeTruthy();
  }, 20_000);
});

describe("Slow or loud with Performance's apps", () => {
  it("names the frozen app first and opens its row in Performance", async () => {
    await open("overview");
    await openSlowLoud();
    const sheet = within(await screen.findByRole("dialog", { name: /Atlas/ }));
    const cause = await sheet.findByText("Microsoft Excel isn't responding", {}, { timeout: 4000 });
    fireEvent.click(within(cause.closest("li")!).getByRole("button", { name: "Show the app" }));
    await waitFor(() => expect(location.hash).toBe("#running"));
    await appsList();
    expect(within(row("Microsoft Excel")).getByRole("button", { name: "End this app…" })).toBeTruthy();
  }, 20_000);
});
