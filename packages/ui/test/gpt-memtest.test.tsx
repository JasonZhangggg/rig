// Windows' memory test on the memory page and the disk conversion to GPT on the motherboard's BIOS tab: what a person
// sees before, on Rig's red card, and after.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classifyEvent, type PCEvent } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import type { BoardHover } from "../src/boardScene";

DemoClient.pace = 0;

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));
// pdf.js needs a real browser: the manual viewer draws nothing here.
vi.mock("../src/manuals/pdf", () => ({
  loadPdfjs: async () => { throw new Error("No pdf.js in tests"); },
  closePdf: async () => {},
  readPdf: async () => ({ pages: [], pageCount: 0 }),
  renderPage: async () => ({ pageCount: 12, height: 900 }),
  isCancelled: () => false,
}));

// The board view's calls, and its pointer, without WebGL.
const board = vi.hoisted(() => ({ calls: [] as [string, unknown][], point: null as ((h: BoardHover | null) => void) | null, shape: null as null | { form: string; source: string; layoutFrom?: string }, intro: undefined as boolean | undefined }));
vi.mock("../src/boardScene", async (real) => ({
  ...(await real<typeof import("../src/boardScene")>()),
  createBoardScene: (_el: HTMLElement, shape: typeof board.shape, opts: { onHover?: (h: BoardHover | null) => void; intro?: boolean }) => {
    board.shape = shape;
    board.intro = opts.intro;
    board.point = opts.onHover ?? null;
    const rec = (name: string) => (arg?: unknown) => { board.calls.push([name, arg]); };
    return {
      highlight: rec("highlight"), hover: rec("hover"), reset: rec("reset"), setUsage: rec("setUsage"), setHeat: rec("setHeat"), dispose: rec("dispose"), stats: () => ({ frames: 0 }),
      setCables: rec("setCables"), hoverCable: rec("hoverCable"), focusCable: rec("focusCable"), setPlan: rec("setPlan"),
    };
  },
}));

const { RigApp } = await import("../src/App");
// jsdom has no PointerEvent, so a pointer would carry no type; a mouse event with a pointer type stands in.
if (!("PointerEvent" in window)) {
  class PointerEvent extends MouseEvent {
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerType = init.pointerType ?? "mouse"; }
  }
  Object.assign(window, { PointerEvent });
}
const { closeManual } = await import("../src/manuals/viewerState");

beforeEach(() => {
  location.hash = "";
  localStorage.clear();
  board.calls = [];
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("min-width: 1101px"), media: q, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => { act(() => closeManual()); cleanup(); vi.unstubAllGlobals(); });


async function openPart(name: RegExp, client = new DemoClient()) {
  location.hash = "pc";
  client.shelf.delay = 0;
  render(<RigApp client={client} />);
  fireEvent.click(await screen.findByRole("button", { name }));
  return client;
}

const section = async (heading: string) => (await screen.findByRole("heading", { name: heading })).closest("section")!;
/** The one in front: a change's dialog opens over the sheet it was started from, which can't be reached meanwhile. */
const dialog = () => screen.getAllByRole("dialog").at(-1)!;

/** Types the red card's word, ticks its box when it has one, and presses Apply. */
async function approve(word: string) {
  const box = await within(dialog()).findByRole("textbox");
  fireEvent.change(box, { target: { value: word } });
  const tick = within(dialog()).queryByRole("checkbox");
  if (tick) fireEvent.click(tick);
  fireEvent.click(within(dialog()).getByRole("button", { name: "Apply" }));
}

const event = (t: number, source: string, id: number, message: string, level: PCEvent["level"] = "error"): PCEvent => ({ t, log: "System", source, id, level, message, kind: classifyEvent({ source, id, message }) });
class WithEvents extends DemoClient {
  constructor(private extra: PCEvent[]) { super(); }
  override async events(id: string) { return [...this.extra, ...(await super.events(id))]; }
}

describe("Converting the system disk to GPT, from the BIOS tab", () => {
  it("shows a PC that starts the older way on a three-step track, converts on the red card, then points at the BIOS", async () => {
    await openPart(/^Motherboard/);
    await screen.findByRole("tab", { name: "Slots" });
    fireEvent.click(screen.getByRole("tab", { name: "BIOS" }));
    // The Boot mode row has the tab's one filled button, which opens the steps.
    const how = await screen.findByRole("button", { name: "See how to switch" }, { timeout: 4000 });
    expect(how.closest('[role="tabpanel"]')!.querySelectorAll(".btn.primary")).toHaveLength(1);
    fireEvent.click(how);
    const boot = await screen.findByRole("dialog", { name: "Switch to UEFI" });
    expect(within(boot).getByText("System disk: MBR")).toBeTruthy();
    const steps = within(within(boot).getByRole("list", { name: "Steps to Secure Boot and Windows 11" })).getAllByRole("listitem");
    expect(steps.map((s) => [s.className, s.querySelector("b")!.textContent])).toEqual([["is-now", "Disk to GPT"], ["is-next", "BIOS to UEFI"], ["is-next", "Secure Boot on"]]);
    expect(steps[0].textContent).toContain("Disk 0, Samsung SSD 990 PRO 2TB: MBR");
    expect(within(boot).getByText("Windows' check passed: this disk can be converted.")).toBeTruthy();
    expect(within(boot).getByRole("heading", { name: "Right after converting: switch the BIOS to UEFI" })).toBeTruthy();

    fireEvent.click(within(boot).getByRole("button", { name: "Convert to GPT…" }));
    await within(dialog()).findByText("This converts the disk Windows starts from, and it can't be undone. Switch the BIOS to UEFI right after.");
    expect(within(dialog()).getByText("Can't be undone")).toBeTruthy();
    const facts = within(dialog()).getByRole("list", { name: "Before you convert" });
    expect(within(facts).getAllByRole("listitem").map((li) => [li.className, li.textContent])).toEqual([
      ["is-ok", "Your files, apps and Windows stay. Nothing is erased."],
      ["is-bad", "Right after, switch the BIOS to UEFI. Until you do, Windows won't start."],
      ["is-warn", "Drive encryption (BitLocker) must be suspended first. Rig won't start while it's on."],
      ["is-ok", "Windows checks the disk again first, and Rig makes a restore point."],
    ]);
    expect(within(dialog()).getByText(/No\. The disk can't go back to MBR/)).toBeTruthy();
    expect(within(dialog()).getByRole("button", { name: "Apply" }).hasAttribute("disabled")).toBe(true);
    await approve("convert");
    await within(dialog()).findByText(/The disk is GPT now, and your files are where they were\. Next: switch the BIOS to UEFI/);
    // Nothing to undo: no Undo button.
    expect(within(dialog()).queryByRole("button", { name: /Undo/ })).toBeNull();

    fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(within(boot).getByText("System disk: GPT")).toBeTruthy());
    const after = within(within(boot).getByRole("list", { name: "Steps to Secure Boot and Windows 11" })).getAllByRole("listitem");
    expect(after.map((s) => s.className)).toEqual(["is-done", "is-now", "is-next"]);
    expect(within(boot).getByRole("heading", { name: "Next: switch the BIOS to UEFI" })).toBeTruthy();
    expect(within(boot).getByText("Press F10 to save and restart. Windows now starts the modern way.")).toBeTruthy();
    expect(within(boot).getByRole("button", { name: "Show me how on my board" })).toBeTruthy();
  });
});

describe("Windows' memory test, from the memory page", () => {
  // It came in once Windows' log was read and pushed Upgrade, under it, down the page.
  it("holds the memory test's place while Windows' log is read", async () => {
    const client = new DemoClient();
    let answer!: (e: PCEvent[]) => void;
    vi.spyOn(client, "events").mockReturnValue(new Promise((r) => { answer = r; }));
    await openPart(/^Memory/, client);
    fireEvent.click(await screen.findByRole("tab", { name: "Test" }));
    const test = await section("Memory test");
    within(test).getByText("Checking…");
    await act(async () => answer([]));
    within(test).getByText("Not tested yet");
  });

  it("restarts to test on the red card with a minute and Cancel, then shows the result as a green chip", async () => {
    await openPart(/^Memory/);
    fireEvent.click(await screen.findByRole("tab", { name: "Test" }));
    const test = await section("Memory test");
    expect(within(test).getByText("Not tested yet")).toBeTruthy();
    const button = within(test).getByRole("button", { name: "Test memory…" });
    // Nothing points at memory, so it is a plain button.
    expect(button.className).not.toContain("primary");
    fireEvent.click(button);
    expect(within(dialog()).getByRole("button", { name: "At the next restart" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(dialog()).getByRole("button", { name: "Restart now" }));
    await within(dialog()).findByText("This restarts your PC in one minute and tests its memory.");
    expect(within(within(dialog()).getByRole("list", { name: "Before you start" })).getAllByRole("listitem").map((li) => li.className)).toEqual(["is-ok", "is-warn", "is-ok", "is-bad"]);
    await approve("restart");
    expect((await within(dialog()).findByRole("timer")).textContent).toMatch(/^Restarting in [01]:\d\d\. Save your work now\. The memory test runs first, then Windows starts\.$/);
    expect(within(dialog()).getByRole("button", { name: "Cancel restart" })).toBeTruthy();
    // The choice of when is settled once the change is made.
    expect(within(dialog()).queryByRole("group", { name: "When" })).toBeNull();
    fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
    const day = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const chip = await within(test).findByText(`No memory errors found, ${day}`);
    expect(chip.className).toBe("chip ok");
  });

  it("sets the test for the next restart, says so, and takes it off with Undo", async () => {
    await openPart(/^Memory/);
    fireEvent.click(await screen.findByRole("tab", { name: "Test" }));
    const test = await section("Memory test");
    fireEvent.click(within(test).getByRole("button", { name: "Test memory…" }));
    await within(dialog()).findByText("This changes how Windows starts once: the next restart runs Windows' memory test first.");
    await approve("test");
    await within(dialog()).findByText("Windows' memory test runs the next time you restart. Rig shows the result on the memory page after.");
    fireEvent.click(within(dialog()).getByRole("button", { name: "Undo" }));
    await within(dialog()).findByText("The memory test is off the next restart.");
    fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
  });

  it("leads with the test after memory crashes, and gives the next steps after errors", async () => {
    const now = Date.now();
    await openPart(/^Memory/, new WithEvents([
      event(now - 3600e3, "Microsoft-Windows-MemoryDiagnostics-Results", 1202, "errors"),
      event(now - 2 * 864e5, "Microsoft-Windows-WER-SystemErrorReporting", 1001, "The computer has rebooted from a bugcheck. The bugcheck was: 0x0000001a (0x0)."),
    ]));
    fireEvent.click(await screen.findByRole("tab", { name: "Test" }));
    const test = await section("Memory test");
    expect((await within(test).findByText("Windows found memory errors")).className).toBe("chip bad");
    expect(within(test).getByRole("note").textContent).toBe("A blue screen in the last month points at memory (0x1A MEMORY_MANAGEMENT). A memory test is the first check.");
    expect(within(within(test).getByRole("list", { name: "What to do next" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Turn off XMP or EXPO in the BIOS, so memory runs at its standard speed, and test again.",
      "If it still fails, test one stick at a time: leave one in, test, then swap.",
      "The stick that fails on its own is the bad one. Most memory has a lifetime warranty.",
    ]);
    expect(within(test).getByRole("button", { name: "Test again…" }).className).toContain("primary");
  });
});
