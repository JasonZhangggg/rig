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

const appsList = async () => within(await screen.findByRole("treegrid", { name: "Apps" }, { timeout: 4000 }));
/** The names of the rows under a heading, in order. */
const names = (group = "Apps") => [...screen.getByRole("rowgroup", { name: group }).querySelectorAll(".rn-name b")].map((b) => b.textContent);
const row = (name: string) => screen.getByText(name, { selector: ".rn-name b" }).closest("tr")!;
/** The row's details, in the pop-up. */
const details = async (name: string) => { fireEvent.click(row(name)); return within(await screen.findByRole("dialog", { name })); };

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
    expect(names().slice(0, 2)).toEqual(["Microsoft Excel", "HandBrake"]);
    const excel = row("Microsoft Excel");
    expect(within(excel).getByText("Not responding").className).toBe("chip bad");
    expect(excel.className).toContain("is-hung");
    // Each row has a figure for the processor, graphics, memory and the drives, shaded by its share of all there is.
    const hb = row("HandBrake"), cell = (name: RegExp | string) => within(hb).getByLabelText(name) as HTMLElement, share = (name: RegExp | string) => Number(cell(name).style.getPropertyValue("--share"));
    expect(cell(/^Drives \d+\.\d MB\/s$/)).toBeTruthy();
    expect(share(/^Processor \d+%$/)).toBeGreaterThan(share("Graphics 4%"));
    expect(cell(/^Memory 1\.\d GB$/)).toBeTruthy();
    // The whole PC heads each column, from the same read, and two thirds of the memory in use isn't a warning.
    const heads = screen.getAllByRole("columnheader").map((h) => h.textContent).slice(0, 6);
    expect(heads).toEqual([expect.stringMatching(/^\d+ ?processes Name$/), expect.stringMatching(/^\d+ ?% Processor$/), expect.stringMatching(/^\d+ ?% Graphics$/), expect.stringMatching(/^\d+\.\d ?GB Memory$/), expect.stringMatching(/^\d+\.\d ?MB\/s Drives$/), expect.stringMatching(/^\d+\.\d ?MB\/s Network$/)]);
    expect(document.querySelector(".rn-col .is-look")).toBeNull();
    // What has no window, and Windows' own processes, are under it in groups of their own.
    expect(names("Background")).toContain("Microsoft OneDrive");
    expect(names("Windows")).toContain("Desktop Window Manager");
  }, 20_000);

  it("sorts by the measure picked", async () => {
    await open("running");
    await appsList();
    fireEvent.click(screen.getByRole("button", { name: /Memory$/ }));
    expect(screen.getByRole("columnheader", { name: /Memory$/ }).getAttribute("aria-sort")).toBe("descending");
    // The frozen app stays first; the rest by memory.
    expect(names().slice(0, 3)).toEqual(["Microsoft Excel", "Google Chrome", "HandBrake"]);
  }, 20_000);

  it("ends a frozen app on Rig's card, which says plainly what's lost and that there's no undo, then says it's gone", async () => {
    const client = await open("running");
    await appsList();
    const excel = await details("Microsoft Excel");
    expect(excel.getByText(/^Windows says Microsoft Excel isn't responding\. It may come back by itself in a minute\. If it doesn't, end it\.$/)).toBeTruthy();
    expect(excel.getByText("Budget 2027.xlsx - Excel")).toBeTruthy();
    const end = excel.getByRole("button", { name: "End…" });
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
    // Its row and its details stay while they're open, marked Ended: nothing is read or asked again.
    await waitFor(() => expect(within(row("Microsoft Excel")).getByText("Ended", { selector: ".chip" })).toBeTruthy(), { timeout: 4000 });
    await new Promise((r) => setTimeout(r, 2300));
    const after = within(screen.getByRole("dialog", { name: "Microsoft Excel" }));
    expect(after.getByText("Excel is closed. Rig checked: none of its processes are running.")).toBeTruthy();
    expect(after.queryByRole("button", { name: "Show what runs" })).toBeNull();
    expect((await client.changes("demo-atlas"))[0]).toMatchObject({ title: "End Excel", by: "you", status: "applied" });
    fireEvent.click(after.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByText("Microsoft Excel", { selector: ".rn-name b" })).toBeNull(), { timeout: 4000 });
  }, 20_000);

  it("lowers an app's priority with Undo, and marks its row until then", async () => {
    await open("running");
    await appsList();
    const sheet = await details("HandBrake");
    fireEvent.click(sheet.getByRole("button", { name: "Priority, Normal" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Below normal…" }));
    const card = within(await screen.findByRole("region", { name: "Lower HandBrake's priority" }, { timeout: 4000 }));
    await waitFor(() => expect(card.getByRole("list", { name: "What changes" }).textContent).toBe("Priority:Normal→ changed to Below normal"), { timeout: 4000 });
    await apply(card);
    expect(await screen.findByText(/^HandBrake runs at Below normal priority now/, {}, { timeout: 4000 })).toBeTruthy();
    await waitFor(() => expect(within(row("HandBrake")).getByText("Below normal priority")).toBeTruthy(), { timeout: 4000 });
    // The card stays with its Undo; its details have the way to any other.
    fireEvent.click(sheet.getByRole("button", { name: "See its details" }));
    expect(sheet.getByRole("button", { name: "Priority, Below normal" })).toBeTruthy();
  }, 20_000);

  it("offers only a restart for File Explorer, and leaves Windows' own processes and Rig alone with the reason", async () => {
    await open("running");
    await appsList();
    const ex = await details("Windows Explorer"), shut = (d: ReturnType<typeof within>) => fireEvent.click(d.getByRole("button", { name: "Close" }));
    expect(ex.getByRole("button", { name: "Restart File Explorer…" })).toBeTruthy();
    expect(ex.queryByRole("button", { name: "End…" })).toBeNull();
    shut(ex);
    for (const [name, why] of [["Rig", "This is Rig."], ["Client Server Runtime Process", "Part of Windows itself. Ending it can crash Windows or sign you out, so Rig leaves it alone."], ["Service Host", /^Part of Windows itself/]] as const) {
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      const d = await details(name);
      expect(d.getByText(why)).toBeTruthy();
      expect(d.queryByRole("button", { name: /^(End|Close…|Turn on|Priority)/ })).toBeNull();
      shut(d);
    }
  }, 20_000);

  it("shows a helper that lists no processes what it can, and hides the rest", async () => {
    const client = new DemoClient(), whole = client.runningApps.bind(client);
    client.runningApps = async (id) => { const r = await whole(id); return { ...r, apps: r.apps.map(({ procs: _p, netKBps: _n, publisher: _b, path: _f, gpuMemMb: _g, gpuEngine: _e, ...a }) => a) }; };
    for (const k of ["appLook", "services", "startupEntries", "pcUsers", "appsUsed", "showApp"]) (client as unknown as Record<string, unknown>)[k] = undefined;
    await open("running", client);
    await appsList();
    expect(screen.queryByRole("button", { name: "Processes" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Services" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Run a new task" })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: /Network$/ })).toBeNull();
    expect((screen.getByRole("radio", { name: "Week" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.contextMenu(row("Discord"), { button: 2 });
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Priority", "Search online", "CopyCtrl+C", "End…Del"]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    const d = await details("Discord");
    expect(d.getByRole("button", { name: "End…" })).toBeTruthy();
    expect(d.queryByText("Efficiency mode")).toBeNull();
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
    expect(within(await screen.findByRole("dialog", { name: "Microsoft Excel" })).getByRole("button", { name: "End…" })).toBeTruthy();
  }, 20_000);
});
