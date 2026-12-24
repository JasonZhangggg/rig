// Facts from the board's manual, each with its page, on the part pages and in Upgrades' fit checks. The demo's board
// manual gives them, as a read of its spec and slot pages would.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient, sampleBoardFacts } from "@rig/core/demo";
import type { Manual, RigClient } from "@rig/core";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
vi.mock("../src/manuals/pdf", () => ({
  loadPdfjs: async () => { throw new Error("No pdf.js in tests"); },
  closePdf: async () => {},
  readPdf: async () => ({ pages: [], pageCount: 0 }),
  renderPage: async () => ({ pageCount: 12, height: 900 }),
  isCancelled: () => false,
}));

const { RigApp } = await import("../src/App");
const { closeManual } = await import("../src/manuals/viewerState");
const { factsFor, forgetFactRuns } = await import("../src/manuals/manualFacts");
const { checkWhat } = await import("../src/pages/upgrades/fitReason");

async function show(route: string, client = new DemoClient()) {
  location.hash = route;
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  return client;
}

async function part(name: RegExp) {
  await show("pc");
  fireEvent.click(await screen.findByRole("button", { name }));
}

const viewerPage = async () => (within(await screen.findByRole("dialog", { name: /Manual|MAG B650/ })).getByLabelText("Page number") as HTMLInputElement).value;
const fromManual = async () => within(await screen.findByRole("region", { name: "From your manual" }));

beforeEach(() => { location.hash = ""; localStorage.clear(); forgetFactRuns(); window.scrollTo = () => {}; });
afterEach(() => { act(() => closeManual()); cleanup(); });

describe("Facts from the board's manual", { timeout: 20000 }, () => {
  it("the memory page quotes the slot order with its page", async () => {
    await part(/^Memory/);
    fireEvent.click(await screen.findByRole("tab", { name: "Manual" }));
    const said = await fromManual();
    expect(said.getByText(/^Fill A2 first, then B2\./)).toBeTruthy();
    expect(said.getByText(/^Takes up to 192 GB\./)).toBeTruthy();
    fireEvent.click(said.getByRole("button", { name: "Your manual, page 7" }));
    expect(await viewerPage()).toBe("7");
  });

  it("the storage, fans and motherboard pages quote their facts with their pages", async () => {
    await part(/^Storage/);
    expect((await fromManual()).getByText(/^3 M\.2 slots\. M2_3 shares lanes with PCI_E2/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Your manual, page 8" })).toBeTruthy();
    cleanup();

    await part(/^Cooling|^Case fans/);
    expect((await fromManual()).getByText(/PUMP_FAN at 3 A/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Your manual, page 10" })).toBeTruthy();
    cleanup();

    await part(/^Motherboard/);
    fireEvent.click(await screen.findByRole("tab", { name: "BIOS" }));
    const bios = await fromManual();
    expect(bios.getByText(/BIOS Flashback/)).toBeTruthy();
    // The boot mode card above links the same page for its BIOS steps.
    expect(bios.getByRole("button", { name: "Your manual, page 3" })).toBeTruthy();
  });

  it("Upgrades names the manual page a fit leans on, and opens it", async () => {
    await show("upgrades");
    const rail = () => within(screen.getByRole("navigation", { name: "Kinds of part" }));
    const row = (name: RegExp) => screen.getAllByRole("button", { name })[0].closest("li")!;
    fireEvent.click(await rail().findByRole("button", { name: /Memory/ }));
    const kit = row(/Corsair Vengeance 32 GB/);
    expect(within(kit).getByText("Fits")).toBeTruthy();
    fireEvent.click(within(kit).getByRole("button", { expanded: false }));
    expect(await within(kit).findByText(/^Your manual says up to 192 GB\./)).toBeTruthy();
    fireEvent.click(within(kit).getByRole("button", { name: "Your manual, page 3" }));
    expect(await viewerPage()).toBe("3");
    act(() => closeManual());

    fireEvent.click(rail().getByRole("button", { name: /Storage/ }));
    // The rail says the PC has a drive of the same name, so the shop's row is the one whose name starts with it.
    const drive = row(/^Samsung 990 PRO 2 TB/);
    fireEvent.click(within(drive).getByRole("button", { expanded: false }));
    expect(within(drive).getByText("Goes in one of the 2 free M.2 slots.")).toBeTruthy();
    expect(within(drive).getByText(/^Your manual shows 3 M\.2 slots\./)).toBeTruthy();
    expect(within(drive).getByRole("button", { name: "Your manual, page 8" })).toBeTruthy();
    // The board's half of a fan check is settled; the case's half is still yours, and the row says so.
    fireEvent.click(rail().getByRole("button", { name: /Case fans/ }));
    const fans = row(/Arctic P14/);
    expect(within(fans).getByText(/free fan mounts in your case/)).toBeTruthy();
    fireEvent.click(within(fans).getByRole("button", { expanded: false }));
    expect(within(fans).getByText(/^Your board has 3 case fan headers, at 1 A each\./)).toBeTruthy();
  });

  it("gives each new check its few words after Check first", () => {
    const check = (why: string) => checkWhat({ verdict: "check", why, also: [] });
    expect(check("Goes into the 2 free slots for 192 GB in all. Check your board's manual for the most memory it takes.")).toBe("the most memory your board takes");
    expect(check("Goes in a free M.2 slot, but a drive in M2_2 turns off SATA3 and SATA4. Check Atlas's SATA drive isn't on one of them.")).toBe("SATA ports it turns off");
    expect(check("Check your case for free 140 mm mounts.")).toBe("free fan mounts in your case");
  });

  it("keeps a board's facts on this device, so the next look reads nothing", async () => {
    const client = new DemoClient();
    const read = vi.spyOn(client, "manualFacts");
    await show("pc", client);
    fireEvent.click(await screen.findByRole("button", { name: /^Memory/ }));
    fireEvent.click(await screen.findByRole("tab", { name: "Manual" }));
    await fromManual();
    cleanup();
    forgetFactRuns();
    await show("pc", client);
    fireEvent.click(await screen.findByRole("button", { name: /^Memory/ }));
    fireEvent.click(await screen.findByRole("tab", { name: "Manual" }));
    await fromManual();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("keeps facts per manual, so a replaced manual is read again", async () => {
    const read = vi.fn(async (_pc: string, id: string) => ({ manualId: id, ...sampleBoardFacts }));
    const client = { manualFacts: read } as unknown as RigClient;
    const board = { id: "m1", kind: "motherboard", maker: "MSI", model: "MAG B650 TOMAHAWK WIFI", indexed: true, pageCount: 12 } as Manual;
    expect(await factsFor(client, "atlas", board)).toEqual(sampleBoardFacts);
    forgetFactRuns();
    await factsFor(client, "atlas", board);
    expect(read).toHaveBeenCalledTimes(1);
    // The same board model's manual, found again: a new copy, or the same one read to more pages.
    await factsFor(client, "atlas", { ...board, id: "m2" });
    await factsFor(client, "atlas", { ...board, pageCount: 14 });
    expect(read.mock.calls.map((c) => c[1])).toEqual(["m1", "m2", "m1"]);
  });

  it("doesn't read a manual again when it found nothing, but tries again after a failed read", async () => {
    const board = { id: "m1", kind: "motherboard", maker: "MSI", model: "MAG B650 TOMAHAWK WIFI", indexed: true, pageCount: 12 } as Manual;
    const none = vi.fn(async () => null);
    expect(await factsFor({ manualFacts: none } as unknown as RigClient, "atlas", board)).toBeNull();
    forgetFactRuns();
    expect(await factsFor({ manualFacts: none } as unknown as RigClient, "atlas", board)).toBeNull();
    expect(none).toHaveBeenCalledTimes(1);

    const other = { ...board, id: "m3" };
    const failing = vi.fn(async () => { throw new Error("The AI is busy."); });
    expect(await factsFor({ manualFacts: failing } as unknown as RigClient, "atlas", other)).toBeNull();
    forgetFactRuns();
    await factsFor({ manualFacts: failing } as unknown as RigClient, "atlas", other);
    expect(failing).toHaveBeenCalledTimes(2);
  });
});
