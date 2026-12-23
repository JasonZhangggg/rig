// Windows settings: every Windows setting Rig knows, with what each is now. The page only shows; a change goes on the
// same card the chat shows, read first and made only once approved.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { RECIPES, type Change } from "@rig/core";
import { DemoClient } from "@rig/core/demo";
import { computed } from "./cascade";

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
const dialog = (name: string) => within(screen.getByRole("dialog", { name }));
const stateOf = (title: string) => screen.getByText(title, { selector: ".row-title span" }).closest("li")!.querySelector(".ws-state")!;
const PS_MISSING = [
  "Get-ItemPropertyValue : Property HideFileExt does not exist at path",
  "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced.",
  "At line:1 char:1",
  "+ Get-ItemPropertyValue -LiteralPath 'HKCU:\\Software\\Microsoft\\Windows\\Cu ...",
  "    + CategoryInfo          : InvalidArgument: (HideFileExt:String) [Get-ItemPropertyValue], PSArgumentException",
  "    + FullyQualifiedErrorId : System.Management.Automation.PSArgumentException,Microsoft.PowerShell.Commands.GetItemPropertyValueCommand",
].join("\r\n");

describe("Windows settings", () => {
  it("sits under Fix problems in the sidebar and opens from it", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    const side = within(screen.getByRole("navigation", { name: "Main" }));
    const fix = side.getByText("Fix problems").closest(".fp-group")!;
    expect(within(fix as HTMLElement).getByRole("link", { name: /^Windows settings/ }).getAttribute("href")).toBe("#windows");
  });

  it("lists the settings by group, each with a plain state in one column and no 'now'", async () => {
    fast();
    await show();
    expect(group("Privacy and ads").getByText("Windows Copilot")).toBeTruthy();
    expect(group("File Explorer").getByText("File extensions")).toBeTruthy();
    await waitFor(() => expect(stateOf("File extensions").textContent).toBe("Windows default"));
    expect(stateOf("Hibernation").textContent).toBe("Windows default");
    expect(stateOf("SysMain (Superfetch)").textContent).toBe("On");
    // Every row has its state in the same column, and none of them repeats "now" or the old "as Windows comes".
    const rows = [...document.querySelectorAll(".ws-page section:not([aria-labelledby='ws-sets']):not([aria-labelledby='ws-clean']) .rows > li")];
    expect(rows.length).toBeGreaterThan(20);
    for (const li of rows) expect(li.querySelectorAll(".ws-state")).toHaveLength(1);
    expect(screen.queryAllByText(/^now$/)).toHaveLength(0);
    for (const li of rows) expect(li.querySelector(".ws-state")!.textContent).not.toMatch(/now|as Windows comes|Set another way/i);
  });

  // A row with Details used to take a wider button column than one without, which pushed its state left, so the states,
  // Details and Change sat at different places down the card.
  it("keeps the state, Details and Change in the same columns on every row, with or without Details", async () => {
    fast();
    await show();
    await waitFor(() => expect(stateOf("File extensions").textContent).toBe("Windows default"));
    const rows = [...document.querySelectorAll(".ws-cols .rows > li")];
    const details = (li: Element) => li.querySelector(".row-acts > [aria-expanded]");
    const withDetails = rows.filter(details);
    const without = rows.filter((li) => !details(li));
    expect(withDetails.length).toBeGreaterThan(0);
    expect(without.length).toBeGreaterThan(0);
    const track = computed(rows[0], "grid-template-columns");
    expect(track).not.toMatch(/auto/);
    for (const li of rows) {
      expect(computed(li, "grid-template-columns")).toBe(track);
      const change = li.querySelector(".row-acts > :not([aria-expanded])");
      if (change) expect(computed(change, "grid-column")).toBe("2");
    }
    for (const li of withDetails) expect(computed(details(li)!, "grid-column")).toBe("1");
    expect(computed(rows[0].querySelector(".row-acts")!, "grid-template-columns")).toBe("5rem 5rem");
  });

  it("says a setting changed outside Rig in plain words", async () => {
    fast();
    const client = new DemoClient();
    const full = await client.readSettings("demo-atlas");
    Object.assign(client, { readSettings: async () => new Map([...full, ["fileExtensions", ["7"]]]) });
    await show(client);
    await waitFor(() => expect(stateOf("File extensions").textContent).toBe("7, set outside Rig"));
  });

  it("opens a change in its own dialog: what it does, the risk and the undo first, the technical part closed", async () => {
    fast();
    await show();
    const opener = rowOf("File extensions").getByRole("button", { name: "Change: File extensions" });
    fireEvent.click(opener);
    expect(screen.queryByRole("group", { name: /Change File extensions/ })).toBeNull();
    const box = dialog("File extensions");
    // What it is now, not just whose setting applies: the dialog used to say only "Now: Windows default."
    expect(box.getByText("Now: Hidden (Windows default).")).toBeTruthy();
    expect((box.getByRole("radio", { name: /^Hidden/ }) as HTMLInputElement).disabled).toBe(true);
    expect((box.getByRole("radio", { name: /^Shown/ }) as HTMLInputElement).checked).toBe(true);
    const card = box.getByRole("region", { name: "File extensions" });
    await within(card).findByRole("button", { name: "Apply" });
    const labels = [...card.querySelectorAll(".cc-sum dt")].map((d) => d.textContent);
    expect(labels).toEqual(["What it does", "Risk", "Undo"]);
    expect(within(card).getByText(/^Shows file extensions/)).toBeTruthy();
    expect(within(card).getByText("Yes. Rig saves how it was first, and Undo puts it back.")).toBeTruthy();
    const tech = within(card).getByText("Technical details").closest("details")!;
    expect(tech.open).toBe(false);
    // The summary comes before the technical part, and the paths and scripts are only inside it.
    expect(card.querySelector(".cc-sum")!.compareDocumentPosition(tech) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const path of within(card).getAllByText(/HKCU|HideFileExt|Set-ItemProperty/)) expect(tech.contains(path)).toBe(true);
    expect(card.querySelector(".cc-pre:not(details .cc-pre)")).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("says Not there for a value that isn't set, never PowerShell's error", async () => {
    fast();
    const client = new DemoClient();
    const preview = client.previewStep.bind(client);
    Object.assign(client, { previewStep: async (...a: Parameters<DemoClient["previewStep"]>) => ({ ...(await preview(...a)), read: PS_MISSING }) });
    await show(client);
    fireEvent.click(rowOf("File extensions").getByRole("button", { name: "Change: File extensions" }));
    const box = dialog("File extensions");
    await box.findByRole("button", { name: "Apply" });
    expect(box.getByText("Not there")).toBeTruthy();
    expect(box.queryByText(/does not exist|CategoryInfo|PSArgumentException/)).toBeNull();
  });

  it("changes nothing until the change is approved in its dialog, then shows the new value, and undoes it there too", async () => {
    fast();
    const client = await show();
    const applied = vi.spyOn(client, "applyStep");
    const before = changesOf(client).length;
    fireEvent.click(rowOf("File extensions").getByRole("button", { name: "Change: File extensions" }));
    const box = dialog("File extensions");
    fireEvent.click(box.getByRole("radio", { name: /^Show/ }));
    const cardEl = within(box.getByRole("region", { name: "File extensions" }));
    const apply = await cardEl.findByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(apply.disabled).toBe(false));
    expect(applied).not.toHaveBeenCalled();
    expect(changesOf(client)).toHaveLength(before);
    fireEvent.click(apply);
    await waitFor(() => expect(changesOf(client)).toHaveLength(before + 1));
    expect(changesOf(client)[0].why).toBe("You chose this on the Windows settings page.");
    await waitFor(() => expect(stateOf("File extensions").textContent).toBe("Shown"));
    const undo = await dialog("File extensions").findByRole("button", { name: "Undo" });
    fireEvent.click(undo);
    await waitFor(() => expect(changesOf(client)[0].status).toBe("undone"));
    await waitFor(() => expect(stateOf("File extensions").textContent).toBe("Windows default"));
  });

  // After Apply the first line read "HideFileExt 1 → 0", and after Undo the card had two Technical details.
  it("says what changed in the setting's own words, keeps the registry under Technical details, and has one Technical details after Undo", async () => {
    fast();
    await show();
    fireEvent.click(rowOf("File extensions").getByRole("button", { name: "Change: File extensions" }));
    // The card is drawn again once applied and once undone, so it's found afresh each time.
    const cardOf = () => dialog("File extensions").getByRole("region", { name: "File extensions" });
    const apply = await within(cardOf()).findByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    await waitFor(() => within(cardOf()).getByRole("button", { name: "Undo" }));
    let card = cardOf();
    const back = card.querySelector(".cc-readback")!;
    expect(back.querySelector(".cc-readback-pair")!.textContent).toBe("File extensionsHidden→ changed to Shown");
    const tech = within(card).getByText("Technical details").closest("details")!;
    for (const raw of within(card).getAllByText(/HideFileExt/)) expect(tech.contains(raw)).toBe(true);
    fireEvent.click(within(card).getByRole("button", { name: "Undo" }));
    await waitFor(() => within(cardOf()).getByText("Undone"));
    card = cardOf();
    await waitFor(() => expect(within(card).getAllByText("Technical details")).toHaveLength(1));
    expect(within(card).getByText("Put back the way it was.")).toBeTruthy();
    expect(card.querySelector(".cc-readback")).toBeNull();
  });

  // An undone Windows setting said only "Undone." in Changes, with no Redo, while power plan, startup and display changes had one.
  it("redoes an undone setting from Changes on a card that reads it again and waits for approval", async () => {
    fast();
    const client = await show();
    fireEvent.click(rowOf("File extensions").getByRole("button", { name: "Change: File extensions" }));
    const cardOf = () => dialog("File extensions").getByRole("region", { name: "File extensions" });
    const apply = await within(cardOf()).findByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    await waitFor(() => within(cardOf()).getByRole("button", { name: "Undo" }));
    fireEvent.click(within(cardOf()).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(changesOf(client)[0].status).toBe("undone"));
    fireEvent.keyDown(document, { key: "Escape" });
    await act(async () => { location.hash = "changes"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const redo = await screen.findByRole("button", { name: "Redo: File extensions: Shown" });
    const applied = vi.spyOn(client, "applyStep");
    const before = changesOf(client).length;
    fireEvent.click(redo);
    const redoCard = () => dialog("File extensions: Shown").getByRole("region", { name: "File extensions" });
    const go = await within(redoCard()).findByRole("button", { name: "Apply" }) as HTMLButtonElement;
    // Nothing changes until it's approved, as the first time.
    expect(applied).not.toHaveBeenCalled();
    expect(changesOf(client)).toHaveLength(before);
    await waitFor(() => expect(go.disabled).toBe(false));
    fireEvent.click(go);
    await waitFor(() => expect(changesOf(client)).toHaveLength(before + 1));
    expect(changesOf(client)[0]).toMatchObject({ status: "applied", title: "File extensions: Shown", why: "You chose Redo in Changes." });
    await waitFor(() => within(redoCard()).getByRole("button", { name: "Undo" }));
    fireEvent.keyDown(document, { key: "Escape" });
    // Made again, so the undone one offers no second Redo.
    await waitFor(() => expect(screen.queryByRole("button", { name: "Redo: File extensions: Shown" })).toBeNull());
  });

  it("says what a change costs before it, and keeps a change that doesn't suit this laptop out of reach", async () => {
    fast();
    await show(new DemoClient(), "demo-pebble");
    const hib = rowOf("Hibernation");
    expect(hib.getByText("Not for laptops")).toBeTruthy();
    fireEvent.click(hib.getByRole("button", { name: "Change: Hibernation" }));
    const change = dialog("Hibernation");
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
    await waitFor(() => expect(stateOf("Windows Copilot").textContent).not.toMatch(/Reading|Not read/));
    const waiting = rowOf("File extensions");
    expect(waiting.queryByText("Reading…")).toBeNull();
    expect(waiting.getByText("Reading").className).toBe("sr-only");
    expect(screen.queryAllByText(/^now$/)).toHaveLength(0);
  });

  it("says Not read quietly, with one line about it, for settings a finished read couldn't get", async () => {
    fast();
    const client = new DemoClient();
    const full = await client.readSettings("demo-atlas");
    const privacyOnly = new Map([...full].filter(([id]) => RECIPES.find((r) => r.id === id)?.group === "privacy"));
    Object.assign(client, { readSettings: async () => privacyOnly });
    await show(client);
    await waitFor(() => expect(rowOf("File extensions").getByText("Not read")).toBeTruthy());
    expect(screen.getByText(/couldn't read some of these just now/)).toBeTruthy();
    expect(stateOf("Windows Copilot").textContent).not.toBe("Not read");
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
    const remove = dialog("Remove Microsoft Clipchamp");
    expect(await remove.findByText(/Undo tries: it installs a fresh copy from the Store/)).toBeTruthy();
    expect(remove.getByText("What it does")).toBeTruthy();
    expect(remove.queryByText("Claude says")).toBeNull();
    expect(remove.getByText("Technical details").closest("details")!.open).toBe(false);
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
    const card = dialog("Clear your temp files");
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
    const cards = within(dialog("The usual changes").getByRole("group", { name: "The usual changes" }));
    expect(cards.getAllByText(new RegExp(`^1 of ${count}$`)).length).toBe(1);
    expect(changesOf(client)).toHaveLength(before);
    const apply = (await cards.findAllByRole("button", { name: /^(Apply|Turn on|Turn off)$/ }))[0] as HTMLButtonElement;
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    await waitFor(() => expect(changesOf(client)).toHaveLength(before + 1));
    expect(changesOf(client)[0].why).toBe("You chose “The usual changes” on the Windows settings page.");
    fireEvent.click(dialog("The usual changes").getByRole("button", { name: "Close" }));
    const undo = await usual.findByRole("button", { name: "Undo The usual changes" });
    fireEvent.click(undo);
    await waitFor(() => expect(changesOf(client)[0].status).toBe("undone"));
  });

  it("offers the settings made on another of your computers, as a set to make here", async () => {
    fast();
    const client = await show();
    fireEvent.click(rowOf("File extensions").getByRole("button", { name: "Change: File extensions" }));
    const change = dialog("File extensions");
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
    const cards = dialog(`Your settings from ${name}`);
    expect(await cards.findByText(/Shows file extensions/)).toBeTruthy();
    expect(changesOf(client, "demo-pebble").some((c) => c.why.includes("Your settings from"))).toBe(false);
  }, 15000);
});
