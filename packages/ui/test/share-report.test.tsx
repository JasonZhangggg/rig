// Share a report: from the PC menu, Logs, Ctrl K or Ask, one piece of Markdown with the PC's specs, health, crashes and
// drivers, personal details left out, to preview, copy or save.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); DemoClient.pace = 0; window.scrollTo = () => {}; });
afterEach(() => { cleanup(); DemoClient.pace = 1; Reflect.deleteProperty(navigator, "clipboard"); vi.restoreAllMocks(); });

async function start() {
  render(<RigApp client={new DemoClient()} />);
  await screen.findByText(/Things to look at/i);
}

async function fromPcMenu() {
  await start();
  fireEvent.click(screen.getByRole("button", { name: /switch PC$/ }));
  fireEvent.click(within(screen.getByRole("menu", { name: "Switch PC" })).getByRole("menuitem", { name: /^Share a report/ }));
  return screen.getByRole("dialog", { name: "Share a report" });
}

const preview = async (dialog: HTMLElement) => (await within(dialog).findByRole("generic", { name: "Preview of the report" }, { timeout: 4000 })).textContent ?? "";

describe("Share a report", () => {
  it("opens from the PC menu with every section in, the report as it will paste, and Atlas's name left out", async () => {
    const dialog = await fromPcMenu();
    const text = await preview(dialog);
    expect(text).toMatch(/^## My PC: Windows 11 Pro 24H2/);
    expect(text).toContain("| Processor | AMD Ryzen 7 7800X3D |");
    expect(text).toContain("### Crashes and errors (last 30 days)");
    expect(text).toContain("| Dec");
    expect(text).toContain("### Drivers");
    expect(text).toContain("NVIDIA GeForce RTX 4070 SUPER | NVIDIA | 565.90");
    expect(text).toContain("Turned off NVIDIA Broadcast at startup");
    expect(text).not.toContain("Atlas");
    const include = within(within(dialog).getByRole("group", { name: "Include" }));
    expect(include.getAllByRole("checkbox").every((c) => (c as HTMLInputElement).checked)).toBe(true);
    // Each privacy kind is left out by default, and the list says how many it found.
    const out = within(within(dialog).getByRole("group", { name: "Left out" }));
    expect(out.getAllByRole("checkbox").map((c) => (c as HTMLInputElement).checked)).toEqual([true, true, true, true, true, true, true]);
    expect(out.getByRole("checkbox", { name: /^PC name/ }).getAttribute("aria-describedby")).toBe("sr-n-pcName");
  });

  it("leaves a section out when unticked, and shares a detail the person chose to share", async () => {
    const dialog = await fromPcMenu();
    await preview(dialog);
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /^Drivers/ }));
    expect(await preview(dialog)).not.toContain("### Drivers");
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /^Recent crashes and errors/ }));
    expect(await preview(dialog)).not.toContain("### Crashes");
    // The last line says what was left out, so whoever reads it knows; sharing the PC name drops it from that line.
    expect(await preview(dialog)).toMatch(/Left out: PC name, user names/);
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /^PC name/ }));
    expect(await preview(dialog)).toMatch(/Left out: user names/);
  });

  it("copies the Markdown, and saves it as a file named by the day", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    let saved: Blob | null = null;
    URL.createObjectURL = vi.fn((b: Blob) => { saved = b; return "blob:rig"; });
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const dialog = await fromPcMenu();
    const text = await preview(dialog);
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy as text" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(text));
    expect(await within(dialog).findByText("Copied")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save as file" }));
    expect(click).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/^Saved pc-report-\d{4}-\d{2}-\d{2}\.md\.$/)).toBeTruthy();
    expect(await new Promise<string>((done) => { const r = new FileReader(); r.onload = () => done(r.result as string); r.readAsText(saved!); })).toBe(text);
  });

  it("opens from Logs and from Ctrl K", { timeout: 20000 }, async () => {
    await start();
    await act(async () => { location.hash = "events"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    fireEvent.click(await screen.findByRole("button", { name: "Share a report…" }));
    expect(screen.getByRole("dialog", { name: "Share a report" })).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    fireEvent.change(await screen.findByRole("textbox", { name: "Search" }), { target: { value: "reddit" } });
    fireEvent.click(await screen.findByRole("button", { name: /^Share a report Atlas.s specs, health, crashes and drivers/ }));
    expect(screen.getByRole("dialog", { name: "Share a report" })).toBeTruthy();
  });

  it("is offered under Ask's answer when they want help from a forum", { timeout: 15000 }, async () => {
    await start();
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const box = await screen.findByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "I want to post on Reddit for help with my crashes" } });
    fireEvent.keyDown(box, { key: "Enter" });
    const offer = await screen.findByRole("button", { name: "Share a report…" }, { timeout: 4000 });
    expect(offer.closest(".msg")!.querySelector(".answer-list li")!.textContent).toBe("Press Share a report below.");
    fireEvent.click(offer);
    expect(await preview(screen.getByRole("dialog", { name: "Share a report" }))).toContain("### Parts");
  });
});
