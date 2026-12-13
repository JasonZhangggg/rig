// Windows settings: every Windows setting Rig knows, with what each is now. The page only shows; a change goes on the
// same card the chat shows, read first and made only once approved.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { Change } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());
function fast() { const pace = DemoClient.pace; DemoClient.pace = 0; onTestFinished(() => { DemoClient.pace = pace; }); }
const changesOf = (c: DemoClient, pc = "demo-atlas") => (c as unknown as { pcs: Record<string, { changes: Change[] }> }).pcs[pc].changes;

async function show(client = new DemoClient(), pc = "demo-atlas") {
  localStorage.setItem("rig.pc", pc);
  location.hash = "windows";
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  await screen.findByRole("heading", { level: 1, name: "Windows settings" });
  return client;
}
const group = (name: string) => within(screen.getByRole("region", { name: new RegExp(`^${name}`) }));
const rowOf = (title: string) => within(screen.getByText(title, { selector: ".row-title span" }).closest("li")!);

describe("Windows settings", () => {
  it("sits under Fix problems in the sidebar and opens from it", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    const side = within(screen.getByRole("navigation", { name: "Main" }));
    const fix = side.getByText("Fix problems").closest(".fp-group")!;
    expect(within(fix as HTMLElement).getByRole("link", { name: /^Windows settings/ }).getAttribute("href")).toBe("#windows");
  });

  it("lists the settings by group and shows what each is now", async () => {
    fast();
    await show();
    expect(group("Privacy and ads").getByText("Windows Copilot")).toBeTruthy();
    expect(group("File Explorer").getByText("File extensions")).toBeTruthy();
    await waitFor(() => expect(rowOf("File extensions").getByText("As Windows comes")).toBeTruthy());
    expect(rowOf("Hibernation").getByText("On, as Windows comes")).toBeTruthy();
    expect(rowOf("SysMain (Superfetch)").getByText("On")).toBeTruthy();
  });

  it("changes nothing until the card is approved, then shows the new value", async () => {
    fast();
    const client = await show();
    const applied = vi.spyOn(client, "applyStep");
    const before = changesOf(client).length;
    fireEvent.click(rowOf("File extensions").getByRole("button", { name: "Change: File extensions" }));
    const change = within(screen.getByRole("group", { name: "Change File extensions" }));
    fireEvent.click(change.getByRole("radio", { name: /^Show/ }));
    const cardEl = within(change.getByRole("region", { name: "File extensions" }));
    const apply = await cardEl.findByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(apply.disabled).toBe(false));
    expect(applied).not.toHaveBeenCalled();
    expect(changesOf(client)).toHaveLength(before);
    fireEvent.click(apply);
    await waitFor(() => expect(changesOf(client)).toHaveLength(before + 1));
    expect(changesOf(client)[0].why).toBe("You chose this on the Windows settings page.");
    await waitFor(() => expect(rowOf("File extensions").getByText("Show")).toBeTruthy());
  });

  it("says what a change costs before it, and keeps a change that doesn't suit this laptop out of reach", async () => {
    fast();
    await show(new DemoClient(), "demo-pebble");
    const hib = rowOf("Hibernation");
    expect(hib.getByText("Not for laptops")).toBeTruthy();
    fireEvent.click(hib.getByRole("button", { name: "Change: Hibernation" }));
    const change = within(screen.getByRole("group", { name: "Change Hibernation" }));
    expect((change.getByRole("radio", { name: /^Off/ }) as HTMLInputElement).disabled).toBe(true);
    expect(change.getByText(/Not for laptops\./)).toBeTruthy();
    expect(rowOf("Update timing").getByText("Read first")).toBeTruthy();
  });

  it("finds settings by any word in them", async () => {
    fast();
    await show();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), { target: { value: "copilot" } });
    expect(screen.getByText("Windows Copilot")).toBeTruthy();
    expect(screen.queryByText("File extensions")).toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), { target: { value: "zzzz" } });
    expect(screen.getByText(/No setting matches/)).toBeTruthy();
  });

  it("offers no change where Rig can't read and make one", async () => {
    const client = new DemoClient();
    Object.assign(client, { readSettings: undefined });
    await show(client);
    expect(rowOf("File extensions").queryByRole("button", { name: /^Change/ })).toBeNull();
    expect(rowOf("File extensions").getByText("Not read")).toBeTruthy();
  });
});
