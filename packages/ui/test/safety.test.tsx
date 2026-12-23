// The Safety tab of My PC and its Home widget, from the demo PCs' readings: a short list of what to do, a tile for
// everything Rig checks, and a sheet for each. Atlas has an update waiting since yesterday for a restart, no backup, an
// unsigned program and an extension from outside the store; Pebble's virus definitions are 9 days old.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { checkStep, type ApplyReply, type HelperStep, type PreviewReply } from "@rig/core";

import { openSheet, tile, titleOf, todoRows } from "./safety-sheet";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { openDetail } = await import("../src/components/DetailSheet");
const { KIND_ORDER } = await import("../src/pages/overview/layout");

const KEY = "rig.dashboard.v1:demo";

describe("safe and up to date", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  afterEach(() => cleanup());

  const show = (pc: string, client = new DemoClient()) => {
    localStorage.setItem("rig.pc", pc);
    location.hash = "safety";
    return render(<RigApp client={client} />);
  };
  const title = () => document.getElementById("safety-h")!.textContent;

  it("says what to do first, each with one button, then a tile for everything it checks", async () => {
    show("demo-atlas");
    await screen.findByRole("heading", { level: 2, name: "4 things to do" }, { timeout: 4000 });
    const rows = await todoRows();
    expect(rows.map(titleOf)).toEqual(["Restart to finish an update", "Your files aren't backed up", "UpdaterSvc starts by itself", "Coupon Finder Pro can read every site you open"]);
    expect(rows.map((r) => within(r).getAllByRole("button").length)).toEqual([1, 1, 1, 1]);
    expect(within(rows[0]).getByText(/^3 more are waiting, 1 for security\. Windows restarts by itself after /)).toBeTruthy();
    // One filled button on the page: the first thing to do.
    expect(document.querySelectorAll(".safety .btn.primary")).toHaveLength(1);
    expect(within(rows[0]).getByRole("button").className).toContain("primary");
    const tiles = within(screen.getByRole("list", { name: "Everything Rig checks" })).getAllByRole("button");
    expect(tiles.map((t) => [t.querySelector("b")!.textContent, t.querySelector("span")!.textContent, t.hasAttribute("data-look")])).toEqual([
      ["Windows updates", "Restart waiting", true], ["Virus protection", expect.stringMatching(/^On, scanned \d days ago$/), false], ["Firewall", "On", false], ["Backup", "Nothing set up", true],
      ["Restore points", expect.stringMatching(/^4, newest [A-Z]/), false], ["Drive encryption", "On for C:", false], ["Starts by itself", "8 programs, 1 to look at", true], ["Browser extensions", "4, 1 to look at", true],
      ["Threats found", "2, all dealt with", false], ["Camera and microphone", "Discord, today", false], ["Website redirects", "2 sites blocked", false], ["Repair Windows", "For when something breaks", false],
    ]);
    expect(screen.getByText("Checked 5 minutes ago")).toBeTruthy();
    // My PC's own line stays on Parts, so two headlines never disagree.
    expect(document.querySelector(".pc-line")).toBeNull();
  }, 20_000);

  it("opens a row's detail in a sheet over the page, and gives the keyboard back when it closes", async () => {
    show("demo-pebble");
    await screen.findByRole("heading", { level: 2, name: "One thing to do" }, { timeout: 4000 });
    const see = screen.getByRole("button", { name: "See how: Virus protection is out of date" });
    see.focus();
    fireEvent.click(see);
    const sheet = within(await screen.findByRole("dialog", { name: "Virus protection" }));
    expect(sheet.getByText("Microsoft Defender, on, updated 9 days ago")).toBeTruthy();
    expect(sheet.getByText(/under Protection updates choose Check for updates/)).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(see);
    // Asking closes the sheet, since the answer comes beside the page.
    fireEvent.click(see);
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Virus protection" })).getByRole("button", { name: "Ask Rig about this" }));
    await screen.findByRole("complementary", { name: "Ask" });
    expect(screen.queryByRole("dialog", { name: "Virus protection" })).toBeNull();
    expect(location.hash).toBe("#safety");
  }, 20_000);

  it("says what the drives hold, how they're encrypted and what the firewall does, in their own sheets", async () => {
    show("demo-atlas");
    expect((await openSheet("Backup")).getByText(/You have 512 GB of your files on C: and 64 GB on D:\.$/)).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    const key = await openSheet("Drive encryption");
    expect(key.getByText("On for C:. The recovery key is saved to your Microsoft account.")).toBeTruthy();
    expect(key.getByText(/sign in at account\.microsoft\.com/)).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    const wall = await openSheet("Firewall");
    expect(wall.getByText("On for every network")).toBeTruthy();
    expect(wall.queryByText("What to do")).toBeNull();
  }, 20_000);

  it("stops asking for a backup once the person says another app keeps one, and asks again when told to", async () => {
    show("demo-atlas");
    await screen.findByRole("heading", { level: 2, name: "4 things to do" }, { timeout: 4000 });
    const sheet = await openSheet("Backup");
    fireEvent.click(sheet.getByRole("button", { name: "I back up another way" }));
    expect(title()).toBe("3 things to do");
    expect((await tile("Backup")).textContent).toContain("Kept another way");
    fireEvent.click(sheet.getByRole("button", { name: "Ask me again" }));
    expect(title()).toBe("4 things to do");
  }, 20_000);

  it("leaves the backup off Home too once the person says another app keeps one", async () => {
    show("demo-atlas");
    const onHome = async () => {
      await act(async () => { location.hash = "overview"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
      await screen.findByText(/Things to look at/i, {}, { timeout: 4000 });
      act(() => openDetail("finding", "all"));
      const all = await screen.findByRole("dialog");
      const said = !!within(all).queryByText("Your files aren't backed up");
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      return said;
    };
    await tile("Backup");
    expect(await onHome()).toBe(true);
    await act(async () => { location.hash = "safety"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    fireEvent.click((await openSheet("Backup")).getByRole("button", { name: "I back up another way" }));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(await onHome()).toBe(false);
  }, 20_000);

  it("opens the page, not an empty sheet, for a link to a detail it doesn't have", async () => {
    show("demo-atlas");
    await tile("Backup");
    act(() => openDetail("safety", "constructor"));
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => openDetail("safety", "backup"));
    expect(await screen.findByRole("dialog", { name: "Backup" })).toBeTruthy();
  }, 20_000);

  it("keeps what a slow check-up found in the row that said it was checking, until it's asked for", async () => {
    const client = new DemoClient(), read = client.securityCheckup.bind(client);
    let answer = () => {};
    const held = new Promise<void>((r) => { answer = r; });
    client.securityCheckup = async (id) => { await held; return read(id); };
    show("demo-atlas", client);
    expect((await todoRows()).map((r) => titleOf(r) ?? r.textContent)).toEqual(["Restart to finish an update", "Your files aren't backed up", expect.stringMatching(/^Checking what starts by itself/)]);
    expect(title()).toBe("2 things to do so far");
    // Its tiles come after a few seconds, with what isn't known yet said so.
    await waitFor(() => expect(document.querySelector("[data-wait]")).toBeNull(), { timeout: 7000 });
    expect((await tile("Starts by itself")).textContent).toContain("Checking…");
    await act(async () => { answer(); });
    await waitFor(() => expect(title()).toBe("4 things to do"));
    const rows = await todoRows();
    expect(rows).toHaveLength(3);
    expect(titleOf(rows[2])).toBe("2 more things to do");
    fireEvent.click(within(rows[2]).getByRole("button", { name: "Show them" }));
    expect((await todoRows()).map(titleOf)).toEqual(["Restart to finish an update", "Your files aren't backed up", "UpdaterSvc starts by itself", "Coupon Finder Pro can read every site you open"]);
  }, 20_000);

  it("lets a long scan's sheet be closed, says it's running, and keeps its result", async () => {
    const client = new DemoClient(), apply = client.applyStep.bind(client);
    let finish = () => {};
    const held = new Promise<void>((r) => { finish = r; });
    client.applyStep = async (...a) => { await held; return apply(...a); };
    show("demo-atlas", client);
    const sheet = await openSheet("Virus protection");
    fireEvent.click(sheet.getByRole("button", { name: "Quick scan…" }));
    const what = await sheet.findByRole("button", { name: "Show what runs" }, { timeout: 4000 }).catch(() => null);
    if (what) fireEvent.click(what);
    const go = await sheet.findByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(go.disabled).toBe(false));
    fireEvent.click(go);
    expect(await sheet.findByText(/You can close this and keep working/)).toBeTruthy();
    // The button that was pressed is gone, so the keyboard is on the page: Escape still closes the sheet.
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    const row = () => screen.getByRole("button", { name: "See: Quick scan" }).closest("div")!;
    expect(row().textContent).toContain("Quick scanRunning.");
    await act(async () => { finish(); });
    await waitFor(() => expect(row().textContent).toContain("Finished"), { timeout: 4000 });
    fireEvent.click(screen.getByRole("button", { name: "See: Quick scan" }));
    expect(await screen.findByText("Defender's quick scan found nothing")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
    await waitFor(() => expect(screen.queryByRole("button", { name: "See: Quick scan" })).toBeNull());
  }, 20_000);

  it("opens the sheet a link asked for", async () => {
    show("demo-atlas");
    act(() => openDetail("safety", "encryption"));
    expect(await screen.findByRole("dialog", { name: "Drive encryption" })).toBeTruthy();
  });

  it("says what to do when System Protection is off, and asks the chat about it all", async () => {
    show("demo-comet");
    await screen.findByRole("button", { name: "Turn them on: Restore points are off" }, { timeout: 4000 });
    expect(screen.getByRole("button", { name: /^See updates: Updates are paused until / })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ask Rig about these" }));
    const side = await screen.findByRole("complementary", { name: "Ask" });
    expect(location.hash).toBe("#safety");
    expect((await within(side).findAllByText(/^Is Comet safe and up to date\?/)).length).toBeGreaterThan(0);
  }, 20_000);

  it("shows the Home widget when it's added, and opens the Safety tab from a row", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    localStorage.setItem(KEY, JSON.stringify({ v: 1, widgets: ["safety", ...KIND_ORDER.filter((k) => k !== "safety")].map((kind) => ({ id: kind, kind, hidden: kind !== "safety", size: "m" })) }));
    render(<RigApp client={new DemoClient()} />);
    expect(await screen.findByRole("heading", { name: "Safe and up to date" })).toBeTruthy();
    const row = await screen.findByRole("button", { name: /^Virus protection is out of date/ });
    expect(row.textContent).toContain("Its list of known viruses is 9 days old, so it can miss new ones.");
    expect(row.getAttribute("data-sev")).toBe("warn");
    expect(screen.getByRole("button", { name: /^Firewall/ }).getAttribute("data-sev")).toBeNull();
    fireEvent.click(row);
    await waitFor(() => expect(location.hash).toBe("#safety"));
    expect(await screen.findByRole("dialog", { name: "Virus protection" })).toBeTruthy();
  });

  it("counts the same on the Home widget as on the tab, recovery included", async () => {
    localStorage.setItem("rig.pc", "demo-comet");
    localStorage.setItem(KEY, JSON.stringify({ v: 1, widgets: ["safety", ...KIND_ORDER.filter((k) => k !== "safety")].map((kind) => ({ id: kind, kind, hidden: kind !== "safety", size: "l" })) }));
    render(<RigApp client={new DemoClient()} />);
    const head = await screen.findByRole("heading", { name: "Safe and up to date" });
    const widget = head.closest("section")!;
    await waitFor(() => expect(widget.textContent).toMatch(/\d things to do, checked/), { timeout: 4000 });
    const said = /(\d+) things to do/.exec(widget.textContent!)![0];
    // They lead the list, so what to do is never what's left out for room.
    expect(within(widget).getAllByRole("button").slice(0, 2).map((b) => b.getAttribute("data-sev"))).toEqual(["warn", "warn"]);
    fireEvent.click(await within(widget).findByRole("button", { name: /^Restore points are off/ }));
    await waitFor(() => expect(location.hash).toBe("#safety"));
    expect(await screen.findByRole("dialog", { name: "Restore points" })).toBeTruthy();
    expect(title()).toBe(said);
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
    await openSheet("Repair Windows");
    const section = screen.getByRole("dialog", { name: "Repair Windows" });
    expect(within(section).getAllByRole("listitem").map((li) => within(li).getByRole("button").getAttribute("aria-label"))).toEqual([
      "Reset Windows Update", "Reset network settings", "Repair Windows' file store", "Repair system files",
    ]);
    expect(within(section).getByText(/none of them can be undone/)).toBeTruthy();
    fireEvent.click(within(section).getByRole("button", { name: "Reset Windows Update" }));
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
