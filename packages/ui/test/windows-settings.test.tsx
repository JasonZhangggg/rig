// Windows settings: every Windows setting Rig knows, with what each is now. The page only shows; a change goes on the
// same card the chat shows, read first and made only once approved.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { RECIPES, type Change } from "@rig/core";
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

  it("fills in each group as its part is read, with a quiet bar and no Reading now while the rest waits", async () => {
    fast();
    const client = new DemoClient();
    const full = await client.readSettings("demo-atlas");
    const privacyOnly = new Map([...full].filter(([id]) => RECIPES.find((r) => r.id === id)?.group === "privacy"));
    Object.assign(client, { readSettings: (_id: string, onPart?: (r: typeof full) => void) => { onPart?.(privacyOnly); return new Promise(() => {}); } });
    await show(client);
    await waitFor(() => expect(rowOf("Windows Copilot").getByText("now")).toBeTruthy());
    const waiting = rowOf("File extensions");
    expect(waiting.queryByText("Reading…")).toBeNull();
    expect(waiting.queryByText("now")).toBeNull();
    expect(waiting.getByText("Reading").className).toBe("sr-only");
  });

  it("says Not read quietly, with one line about it, for settings a finished read couldn't get", async () => {
    fast();
    const client = new DemoClient();
    const full = await client.readSettings("demo-atlas");
    const privacyOnly = new Map([...full].filter(([id]) => RECIPES.find((r) => r.id === id)?.group === "privacy"));
    Object.assign(client, { readSettings: async () => privacyOnly });
    await show(client);
    await waitFor(() => expect(rowOf("File extensions").getByText("Not read")).toBeTruthy());
    expect(rowOf("File extensions").queryByText("now")).toBeNull();
    expect(screen.getByText(/couldn't read some of these just now/)).toBeTruthy();
    expect(rowOf("Windows Copilot").getByText("now")).toBeTruthy();
  });

  it("lists the Store apps that come with Windows, offers Remove only for one that's installed, and removes it only once approved", async () => {
    fast();
    const client = await show();
    const apps = group("Store apps that come with Windows");
    expect(apps.getByText(/strongest check/)).toBeTruthy();
    await waitFor(() => expect(rowOf("Microsoft Clipchamp").getByText("Installed")).toBeTruthy());
    expect(rowOf("Microsoft Copilot").getByText("Not installed")).toBeTruthy();
    expect(rowOf("Microsoft Copilot").queryByRole("button", { name: /Remove/ })).toBeNull();
    const before = changesOf(client).length;
    fireEvent.click(rowOf("Microsoft Clipchamp").getByRole("button", { name: "Remove: Microsoft Clipchamp" }));
    const remove = within(screen.getByRole("group", { name: "Remove Microsoft Clipchamp" }));
    expect(await remove.findByText(/Undo tries: it installs a fresh copy from the Store/)).toBeTruthy();
    expect(remove.getByText("(Rig's own words)")).toBeTruthy();
    expect(remove.queryByText("Claude says")).toBeNull();
    expect(remove.getByRole("region", { name: "Remove Microsoft Clipchamp" })).toBeTruthy();
    const typeIt = await remove.findByLabelText(/to turn on Apply/);
    const word = remove.getByText(/to turn on Apply/).querySelector("b")!.textContent!;
    const apply = remove.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    expect(changesOf(client)).toHaveLength(before);
    fireEvent.change(typeIt, { target: { value: word } });
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    await waitFor(() => expect(changesOf(client)).toHaveLength(before + 1));
    expect(changesOf(client)[0].why).toBe("You chose this on the Windows settings page.");
    await waitFor(() => expect(rowOf("Microsoft Clipchamp").getByText("Not installed")).toBeTruthy());
    expect(rowOf("Microsoft Clipchamp").queryByRole("button", { name: /Remove/ })).toBeNull();
  });

  it("offers to clear temp files with how much would go first, the strongest check, and no undo", async () => {
    fast();
    const client = await show();
    const clean = group("Clean up");
    const row = rowOf("Your temp files");
    expect(row.getByText("No undo")).toBeTruthy();
    expect(clean.getByText(/haven't changed since before yesterday/)).toBeTruthy();
    const before = changesOf(client).length;
    fireEvent.click(row.getByRole("button", { name: "Review: Your temp files" }));
    const card = within(screen.getByRole("group", { name: "Clear your temp files" }));
    expect(await card.findByText(/2\.31 GB in 4,812 files from before/)).toBeTruthy();
    expect(card.getByText("This deletes files, and Rig can't bring them back.")).toBeTruthy();
    expect(card.getByText("No. Deleted files can't come back.")).toBeTruthy();
    const typeIt = await card.findByLabelText(/to turn on Apply/);
    const word = card.getByText(/to turn on Apply/).querySelector("b")!.textContent!;
    const apply = card.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    fireEvent.change(typeIt, { target: { value: word } });
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    await waitFor(() => expect(changesOf(client)).toHaveLength(before + 1));
    expect(await card.findByText(/Rig cleared your temp files\. Left now: Under 1 MB in 6 files/)).toBeTruthy();
    expect(card.queryByRole("button", { name: /^Undo/ })).toBeNull();
  });

  it("finds the temp files cleaner by searching, and hides it for other words", async () => {
    await show();
    const box = screen.getByRole("searchbox", { name: "Search settings" });
    fireEvent.change(box, { target: { value: "temp" } });
    expect(screen.getByRole("region", { name: /^Clean up/ })).toBeTruthy();
    fireEvent.change(box, { target: { value: "dark mode" } });
    expect(screen.queryByRole("region", { name: /^Clean up/ })).toBeNull();
  });

  it("offers a set as the steps this computer still needs, each on its own card, and undoes the set's changes together", async () => {
    fast();
    const client = await show();
    const sets = group("A few at once");
    const usual = within(sets.getByText("The usual changes", { selector: ".row-title span" }).closest("li")!);
    await waitFor(() => expect(usual.getByText(/^\d still to change: /)).toBeTruthy());
    const count = Number(usual.getByRole("button", { name: "Review: The usual changes" }).textContent!.replace("Review ", ""));
    expect(count).toBeGreaterThan(1);
    const before = changesOf(client).length;
    fireEvent.click(usual.getByRole("button", { name: "Review: The usual changes" }));
    const cards = within(screen.getByRole("group", { name: "The usual changes" }));
    expect(cards.getAllByText(new RegExp(`^1 of ${count}$`)).length).toBe(1);
    expect(changesOf(client)).toHaveLength(before);
    const apply = (await cards.findAllByRole("button", { name: "Apply" }))[0] as HTMLButtonElement;
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    await waitFor(() => expect(changesOf(client)).toHaveLength(before + 1));
    expect(changesOf(client)[0].why).toBe("You chose “The usual changes” on the Windows settings page.");
    const undo = await usual.findByRole("button", { name: "Undo The usual changes" });
    fireEvent.click(undo);
    await waitFor(() => expect(changesOf(client)[0].status).toBe("undone"));
  });

  it("offers the settings made on another of your computers, as a set to make here", async () => {
    fast();
    const client = await show();
    fireEvent.click(rowOf("File extensions").getByRole("button", { name: "Change: File extensions" }));
    const change = within(screen.getByRole("group", { name: "Change File extensions" }));
    fireEvent.click(change.getByRole("radio", { name: /^Show/ }));
    const apply = await within(change.getByRole("region", { name: "File extensions" })).findByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    await waitFor(() => expect(changesOf(client)[0].why).toBe("You chose this on the Windows settings page."));
    cleanup();
    await show(client, "demo-pebble");
    const name = (await client.machines()).find((p) => p.id === "demo-atlas")!.name;
    const copy = await screen.findByText(`Your settings from ${name}`, { selector: ".row-title span" });
    const row = within(copy.closest("li")!);
    await waitFor(() => expect(row.getByText(/still to change: .*File extensions/)).toBeTruthy());
    fireEvent.click(row.getByRole("button", { name: `Review: Your settings from ${name}` }));
    const cards = within(screen.getByRole("group", { name: `Your settings from ${name}` }));
    expect(await cards.findByText(/Shows file extensions/)).toBeTruthy();
    expect(changesOf(client, "demo-pebble").some((c) => c.why.includes("Your settings from"))).toBe(false);
  }, 15000);
});
