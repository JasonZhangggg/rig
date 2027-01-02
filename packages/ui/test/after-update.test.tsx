// What the person sees after a Windows update put a change back, the repairs on Safety, and the before-and-after:
// a change made again reads as made again, each step keeps its own button, the website points to the app, focus
// follows the cards, repairs show only for this PC, and the history is read once per visit.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { recipeCommand, type Change, type Command } from "@rig/core";
import { DemoClient, demoApply, demoCards } from "@rig/core/demo";

import { openSheet } from "./safety-sheet";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));
const { RigApp } = await import("../src/App");

async function show(route: string, client: DemoClient, pc = "demo-atlas", host?: { thisPC: () => string }) {
  localStorage.setItem("rig.pc", pc);
  location.hash = route;
  render(<RigApp client={client} host={host} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
}
beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; window.scrollBy = () => {}; });
afterEach(() => cleanup());
const pcsOf = (c: DemoClient) => (c as unknown as { pcs: Record<string, { changes: Change[] }> }).pcs;
function fast() { const pace = DemoClient.pace; DemoClient.pace = 0; onTestFinished(() => { DemoClient.pace = pace; }); }

/** A kept change of the demo's example cards that an update put back, every step of it. */
function putBack(client: DemoClient, keys: string[]) {
  const applied = keys.map((k) => {
    const card = demoCards.find((c) => c.key === k)!;
    const reply = demoApply(card);
    if (reply.outcome !== "applied") throw new Error(k);
    return { step: { kind: "command", cmd: card.cmd }, undo: reply.undo, rows: [] };
  });
  pcsOf(client)["demo-atlas"].changes.push({
    id: "kept", machineId: "demo-atlas", at: new Date(Date.now() - 20 * 864e5).toISOString(), title: "Kept change", by: "you", status: "applied", why: "", result: "", diff: [], tier: 2,
    applied, drift: { at: new Date(Date.now() - 864e5).toISOString(), build: "26100.2894", steps: applied.map((a) => ({ undoId: a.undo.id, back: ["x"], changed: [] })) },
  } as unknown as Change);
}

const keptRow = async () => (await screen.findAllByText("Kept change", { selector: ".lr-row b" })).map((e) => e.closest("li")!).find((li) => li.textContent!.includes("Windows update"))!;
/** Opens its sheet, where it can be made again. */
const opened = (row: HTMLElement) => { fireEvent.click(row.querySelector(".lr-row")!); return screen.getByRole("dialog", { name: "Kept change" }); };
const meta = (row: HTMLElement) => within(row).getByText(/ By you\./).textContent!.replace(/^.*? (?=By you)/, "");

async function makeAgain(row: HTMLElement, idx = 0) {
  fireEvent.click(within(row).getAllByRole("button", { name: "Make it again…" })[idx]);
  fireEvent.click(await within(row).findByRole("button", { name: "Review" }));
  const apply = await within(row).findByRole("button", { name: "Apply" }) as HTMLButtonElement;
  // The sheet shows the script it ran the first time too; this is the card's own, open to read before Apply.
  const script = within(apply.closest("section")!).getByRole("region", { name: "Change script" });
  expect([...row.querySelectorAll("details")].filter((d) => d.contains(script) && !d.open)).toEqual([]);
  await waitFor(() => expect(apply.disabled).toBe(false));
  fireEvent.click(apply);
}

describe("a change an update put back", () => {
  it("reads as made again once it is, and keeps showing what happened", async () => {
    fast();
    const client = new DemoClient();
    putBack(client, ["registry"]);
    await show("changes", client);
    const row = await keptRow();
    expect(meta(row)).toBe("By you. After a Windows update, this is back to how it was before your change. Open it to make it again.");
    const sheet = opened(row);
    await makeAgain(sheet);
    await waitFor(() => expect(meta(row)).toBe("By you. You made it again after the update."));
    expect(within(sheet).queryByRole("button", { name: "Apply" })).toBeNull();
    expect(within(sheet).getByRole("region", { name: "Change one setting" })).toBeTruthy();
    expect(document.activeElement).not.toBe(document.body);
  });

  // An older Rig's policy script stopped itself on any PC with Windows 11 24H2, so making one again always failed.
  it("makes an older Rig's policy change again with today's script, and reads as made again", async () => {
    fast();
    const client = new DemoClient();
    putBack(client, ["registry"]);
    const kept = pcsOf(client)["demo-atlas"].changes.find((c) => c.id === "kept")!.applied[0] as unknown as { step: { cmd: Command } };
    const now = recipeCommand({ kind: "recipe", id: "edgeStartupBoost", params: { state: "off" } }) as Command;
    const refuses = "{ throw 'This PC is managed by a work or school (it is joined to a domain or enrolled in device management), so Rig won''t change its policies. Ask whoever manages it.' }";
    kept.step = { ...kept.step, cmd: { ...now, run: `if (Get-CimInstance -ClassName Win32_ComputerSystem -Filter 'PartOfDomain = TRUE') ${refuses}\nif (Get-ChildItem -LiteralPath 'HKLM:\\SOFTWARE\\Microsoft\\Enrollments') ${refuses}\n${now.run}` } };
    const read = vi.spyOn(client, "previewStep");
    await show("changes", client);
    const row = await keptRow();
    const sheet = opened(row);
    await makeAgain(sheet);
    expect(read.mock.calls[0][1]).toMatchObject({ kind: "command", cmd: { run: now.run } });
    await waitFor(() => expect(meta(row)).toBe("By you. You made it again after the update."));
  });

  it("keeps the button for a step not made again yet", async () => {
    fast();
    const client = new DemoClient();
    putBack(client, ["registry", "recipe"]);
    await show("changes", client);
    const row = await keptRow();
    const sheet = opened(row);
    await makeAgain(sheet, 0);
    await within(sheet).findByRole("region", { name: "Change one setting" });
    await waitFor(() => expect(pcsOf(client)["demo-atlas"].changes.filter((c) => c.title === "Kept change")).toHaveLength(2));
    await new Promise((r) => setTimeout(r, 50));
    expect(within(sheet).getAllByRole("button", { name: "Make it again…" })).toHaveLength(1);
    expect(meta(row)).toMatch(/Open it to make it again\.$/);
  });

  it("points to the Rig app where it can't be made again", async () => {
    const client = new DemoClient();
    putBack(client, ["registry"]);
    Object.assign(client, { previewStep: undefined, applyStep: undefined, undoStep: undefined, caps: { ...client.caps, applyChanges: false } });
    await show("changes", client);
    const row = await keptRow();
    expect(meta(row)).toBe("By you. After a Windows update, this is back to how it was before your change. You can make it again from Rig on that PC.");
    const sheet = opened(row);
    expect(within(sheet).queryAllByRole("button", { name: "Make it again…" })).toHaveLength(0);
  });

  it("keeps focus on its button while the card opens under it, and gives it back on Not now", async () => {
    const client = new DemoClient();
    putBack(client, ["registry"]);
    await show("changes", client);
    const row = await keptRow();
    const sheet = opened(row);
    const again = within(sheet).getByRole("button", { name: "Make it again…" });
    again.focus();
    fireEvent.click(again);
    await within(sheet).findByRole("button", { name: "Review" });
    expect(document.activeElement).toBe(again);
    expect(again.textContent).toBe("Close");
    fireEvent.click(within(sheet).getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Make it again…"));
  });
});

describe("repairs on Safety", () => {
  const section = async () => { await openSheet("Repair Windows"); return screen.getByRole("dialog", { name: "Repair Windows" }); };

  it("reads in the demo, and focus stays on the button that opened the card", async () => {
    fast();
    await show("safety", new DemoClient());
    const s = await section();
    const see = within(s).getByRole("button", { name: "Reset Windows Update" });
    see.focus();
    fireEvent.click(see);
    const read = await within(s).findByRole("button", { name: "Read current settings" });
    expect(document.activeElement).toBe(see);
    fireEvent.click(read);
    expect(await within(s).findByRole("textbox", { name: /type/i })).toBeTruthy();
    fireEvent.click(within(s).getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Reset Windows Update"));
  });

  it("shows only for the PC this Rig app runs on", async () => {
    await show("safety", new DemoClient(), "demo-pebble", { thisPC: () => "demo-atlas" });
    const tiles = within(await screen.findByRole("list", { name: "Everything Rig checks" }));
    expect(tiles.getByRole("button", { name: /^Windows updates/ })).toBeTruthy();
    expect(tiles.queryByRole("button", { name: /^Repair Windows/ })).toBeNull();
  });
});

describe("before and after", () => {
  it("says laptop on a laptop", async () => {
    const client = new DemoClient();
    pcsOf(client)["demo-pebble"].changes.push({
      id: "lap1", machineId: "demo-pebble", at: new Date(Date.now() - 36e5).toISOString(), title: "Turned off Spotify at startup", by: "you", status: "applied", why: "", result: "", diff: [], tier: 1,
      applied: [{ step: { kind: "fix", call: { kind: "startup.app", name: "Spotify", enabled: false } }, undo: { kind: "fix", call: { kind: "startup.app", name: "Spotify", enabled: true } }, rows: [] }],
    } as unknown as Change);
    await show("changes", client, "demo-pebble");
    fireEvent.click((await screen.findByText("Turned off Spotify at startup")).closest("button")!);
    const g = await within(screen.getByRole("dialog")).findByRole("group", { name: "Before and after" });
    expect(g.textContent).toContain("laptop");
    expect(g.textContent).not.toMatch(/\bPC\b/);
  });

  it("reads the history once, not again on undo and redo", async () => {
    const client = new DemoClient();
    const spy = vi.spyOn(client, "history");
    await show("changes", client);
    const row = (await screen.findByText("Turned off NVIDIA Broadcast at startup")).closest("li")!;
    await waitFor(() => expect(spy.mock.calls.filter((c) => c[1] === "30d")).toHaveLength(1));
    const toggle = () => within(row).getAllByRole("button").find((b) => /^(Undo|Redo)$/.test(b.textContent ?? "")) as HTMLButtonElement;
    for (let i = 0; i < 4; i++) { fireEvent.click(toggle()); await waitFor(() => expect(toggle().disabled).toBe(false)); }
    expect(spy.mock.calls.filter((c) => c[1] === "30d")).toHaveLength(1);
  });
});
