// "Safe and up to date": the Safety tab of My PC and its Home widget, from the demo PCs' readings. Atlas has an update
// waiting since yesterday for a restart; Pebble's virus definitions are 9 days old. Everything else reads as fine, with what was read.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { checkStep, type ApplyReply, type HelperStep, type PreviewReply } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { KIND_ORDER } = await import("../src/pages/overview/layout");

const KEY = "rig.dashboard.v1:demo";
const rowsOf = async () => within(await screen.findByRole("list", { name: "Safe and up to date" })).getAllByRole("listitem");

describe("safe and up to date", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  it("shows the four rows on My PC's Safety tab, with a chip only on the one that needs a look", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    location.hash = "safety";
    render(<RigApp client={new DemoClient()} />);
    const rows = await rowsOf();
    expect(rows.map((r) => r.querySelector(".row-title > span")?.textContent)).toEqual(["Windows updates", "Virus protection", "Firewall", "Backup"]);
    expect(within(rows[0]).getByText("Last update 12 days ago")).toBeTruthy();
    expect(within(rows[1]).getByText("9 days old")).toBeTruthy();
    expect(within(rows[1]).getByText("Microsoft Defender, on, updated 9 days ago")).toBeTruthy();
    expect(within(rows[2]).getByText("On for every network")).toBeTruthy();
    expect(within(rows[3]).getByText("File History copied 2 days ago, and a system image")).toBeTruthy();
    expect(rows.flatMap((r) => [...r.querySelectorAll(".chip")]).length).toBe(1);
    // The verdict is the tab's title, and the one row that needs a look is its one filled button, at the foot.
    expect(screen.getByRole("heading", { level: 2, name: "One thing needs a look" })).toBeTruthy();
    expect(screen.getByText("Checked 5 minutes ago")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Ask/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Ask about virus protection" }).className).toContain("primary");
    expect(screen.getByRole("link", { name: "Safety" }).getAttribute("aria-current")).toBe("page");
  });

  it("says a fresh restart is waiting without calling it a problem", async () => {
    location.hash = "safety";
    render(<RigApp client={new DemoClient()} />);
    const rows = await rowsOf();
    expect(within(rows[0]).getByText("Last update yesterday, restart to finish it, 3 updates waiting")).toBeTruthy();
    // Whether the restart matters is said on the row, not behind Details: a row with nothing to do has no Details.
    expect(within(rows[0]).getByText(/Restart when it suits you\./)).toBeTruthy();
    expect(within(rows[0]).getByText("Fine:")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Details:/ })).toBeNull();
    expect(rows.flatMap((r) => [...r.querySelectorAll(".chip")]).length).toBe(0);
    // Under My PC's line about the whole PC (here, a hot graphics card), the all-clear covers every row on the tab, recovery too.
    expect(screen.getByRole("heading", { level: 2, name: "Nothing on this tab needs a look" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Nothing needs a look" })).toBeNull();
    // Nothing to look at: one quiet Ask for all of them, not one per row.
    expect(screen.getAllByRole("button", { name: /^Ask/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Ask Rig about these" }).className).not.toContain("primary");
  });

  it("says why and what to do in Details, and asks the chat about the one that needs a look", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    location.hash = "safety";
    render(<RigApp client={new DemoClient()} />);
    await rowsOf();
    fireEvent.click(screen.getByRole("button", { name: "Details: Virus protection" }));
    expect(screen.getByText(/under Protection updates choose Check for updates/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ask about virus protection" }));
    await screen.findByRole("complementary", { name: "Ask" });
    expect(location.hash).toBe("#safety");
  });

  it("adds restore points, drive encryption and what a dead drive would cost under the four rows, on each demo PC", async () => {
    // The demo's newest restore points were made 2 days 15:23 ago on Atlas and 1 day 19:34 ago on Pebble.
    const day = (days: number, h: number, m: number) => new Date(Date.now() - days * 864e5 - h * 36e5 - m * 60_000).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const recoveryOf = async () => within(await screen.findByRole("list", { name: "Backups and recovery" })).getAllByRole("listitem");
    const seen = (rows: HTMLElement[]) => rows.map((r) => [r.querySelector(".row-title > span")?.textContent, (r.querySelector(".safety-meta > span:first-child") ?? r.querySelector(".row-meta"))?.textContent]);
    for (const [pc, expected] of [
      ["demo-atlas", [["Restore points", `Newest ${day(2, 15, 23)}. System Protection on for C:`], ["Drive encryption", "On for C:. The recovery key is saved to your Microsoft account."], ["If a drive died", "512 GB of your files on C: and 64 GB on D:"]]],
      ["demo-pebble", [["Restore points", `Newest ${day(1, 19, 34)}. System Protection on for C:`], ["Drive encryption", "On for C:. The recovery key is saved to your Microsoft account."], ["If a drive died", "208 GB of your files on C:"]]],
    ] as const) {
      localStorage.setItem("rig.pc", pc);
      location.hash = "safety";
      render(<RigApp client={new DemoClient()} />);
      expect((await rowsOf()).map((r) => r.querySelector(".row-title > span")?.textContent)).toEqual(["Windows updates", "Virus protection", "Firewall", "Backup"]);
      expect(seen(await recoveryOf())).toEqual(expected);
      expect(screen.getByRole("heading", { level: 3, name: "If something goes wrong" })).toBeTruthy();
      cleanup();
    }
  });

  it("says what to do when System Protection is off, and asks the chat about it", async () => {
    localStorage.setItem("rig.pc", "demo-comet");
    location.hash = "safety";
    render(<RigApp client={new DemoClient()} />);
    const [restore] = within(await screen.findByRole("list", { name: "Backups and recovery" })).getAllByRole("listitem");
    expect(within(restore).getByText("Off")).toBeTruthy();
    expect(within(restore).getByText("System Protection is off for C:")).toBeTruthy();
    // Its updates are paused too, and the row says so as the Windows Update list lower down does.
    expect(screen.getByRole("heading", { level: 2, name: "2 things need a look" })).toBeTruthy();
    expect(within((await rowsOf())[0]).getByText(/^Paused until .+, 2 updates waiting$/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Details: Restore points" }));
    expect(screen.getByText(/select drive C:, choose Configure, then Turn on system protection\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ask Rig about these" }));
    const side = await screen.findByRole("complementary", { name: "Ask" });
    expect(location.hash).toBe("#safety");
    expect((await within(side).findAllByText(/^Is Comet safe and up to date\?/)).length).toBeGreaterThan(0);
  });

  it("shows the Home widget when it's added, and opens the Safety tab from a row", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    localStorage.setItem(KEY, JSON.stringify({ v: 1, widgets: ["safety", ...KIND_ORDER.filter((k) => k !== "safety")].map((kind) => ({ id: kind, kind, hidden: kind !== "safety", size: "m" })) }));
    render(<RigApp client={new DemoClient()} />);
    expect(await screen.findByRole("heading", { name: "Safe and up to date" })).toBeTruthy();
    const row = await screen.findByRole("button", { name: /^Virus protection/ });
    expect(row.textContent).toContain("Microsoft Defender, on, updated 9 days ago");
    expect(row.getAttribute("data-sev")).toBe("warn");
    expect(screen.getByRole("button", { name: /^Firewall/ }).getAttribute("data-sev")).toBeNull();
    fireEvent.click(row);
    await waitFor(() => expect(location.hash).toBe("#safety"));
  });

  it("counts the same rows on the Home widget as on the tab, recovery included", async () => {
    localStorage.setItem("rig.pc", "demo-comet");
    localStorage.setItem(KEY, JSON.stringify({ v: 1, widgets: ["safety", ...KIND_ORDER.filter((k) => k !== "safety")].map((kind) => ({ id: kind, kind, hidden: kind !== "safety", size: "l" })) }));
    render(<RigApp client={new DemoClient()} />);
    const head = await screen.findByRole("heading", { name: "Safe and up to date" });
    const widget = head.closest("section")!;
    expect(within(widget).getByText(/^2 things need a look/)).toBeTruthy();
    // They lead the list, so the row that needs a look is never the one left out for room.
    expect(within(widget).getAllByRole("button").slice(0, 2).map((b) => b.getAttribute("data-sev"))).toEqual(["warn", "warn"]);
    const restore = await within(widget).findByRole("button", { name: /^Restore points/ });
    expect(restore.textContent).toContain("System Protection is off for C:");
    expect(restore.getAttribute("data-sev")).toBe("warn");
    fireEvent.click(restore);
    await waitFor(() => expect(location.hash).toBe("#safety"));
    expect(await screen.findByRole("heading", { level: 2, name: "2 things need a look" })).toBeTruthy();
  });

  it("isn't on a new Home, and the problem still shows in Things to look at", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    render(<RigApp client={new DemoClient()} />);
    expect((await screen.findAllByText("Virus definitions are 9 days old")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("heading", { name: "Safe and up to date" })).toBeNull();
  });

  it("offers Windows' own repairs, each run only from its card after a read and the typed word", async () => {
    localStorage.setItem("rig.pc", "demo-atlas");
    location.hash = "safety";
    const client = new DemoClient();
    const previewStep = vi.fn(async (_id: string, step: HelperStep): Promise<PreviewReply> => {
      const verdict = checkStep(step, { tainted: false, byPerson: true });
      if (verdict.status !== "allowed") throw new Error("a repair should be allowed");
      return { outcome: "ready", nonce: "n-1", expiresAt: new Date(Date.now() + 6e5).toISOString(), verdict, read: "Name     Status\nwuauserv Running", touches: [] };
    });
    const applyStep = vi.fn(async (): Promise<ApplyReply> => ({ outcome: "expired" }));
    Object.assign(client, { previewStep, applyStep });
    render(<RigApp client={client} />);
    const section = (await screen.findByRole("heading", { level: 2, name: "Fix a Windows problem" })).closest("section")!;
    expect(within(section).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
      "Reset Windows Update: see what it does", "Reset network settings: see what it does", "Repair Windows' file store: see what it does", "Repair system files: see what it does",
    ]);
    expect(within(section).getByText(/none of them can be undone/)).toBeTruthy();
    fireEvent.click(within(section).getByRole("button", { name: "Reset Windows Update: see what it does" }));
    // Nothing is read or run until the person asks: the card reads first, as the chat's card does.
    expect(previewStep).not.toHaveBeenCalled();
    fireEvent.click(await within(section).findByRole("button", { name: "Read current settings" }));
    await waitFor(() => expect(previewStep).toHaveBeenCalledTimes(1));
    const sent = previewStep.mock.calls[0][1];
    expect(sent.kind === "command" && sent.cmd.run).toContain("Rename-Item -LiteralPath 'C:\\Windows\\SoftwareDistribution'");
    const apply = (await within(section).findByRole("button", { name: "Apply" })) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    const word = within(section).getByText(/^Type/).querySelector("b")!.textContent!;
    fireEvent.change(within(section).getByRole("textbox"), { target: { value: word } });
    expect(apply.disabled).toBe(false);
    fireEvent.click(apply);
    await waitFor(() => expect(applyStep).toHaveBeenCalledWith("demo-atlas", "n-1", expect.objectContaining({ title: "Reset Windows Update", by: "you" })));
  });
});
