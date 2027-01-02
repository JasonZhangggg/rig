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

const TITLES: Record<string, string> = { windows: "Windows settings", "windows/privacy": "Privacy and ads", "windows/explorer": "File Explorer", "windows/power": "Sleep and power", "windows/performance": "Performance", "windows/system": "System", "windows/updates": "Windows Update", "windows/look": "How Windows looks", "windows/apps": "Apps that come with Windows" };
async function go(to: string) {
  await act(async () => { location.hash = to; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  await screen.findByRole("heading", { level: 1, name: TITLES[to] });
}
/** Opens the page, or one of its groups. */
async function show(client = new DemoClient(), pc = "demo-atlas", to = "windows/explorer") {
  localStorage.setItem("rig.pc", pc);
  location.hash = to;
  render(<RigApp client={client} />);
  await go(to);
  return client;
}
const rowEl = (title: string) => screen.getByText(title, { selector: ".lr-what b" }).closest("li")!;
const rowOf = (title: string) => within(rowEl(title));
/** The row is the button: it opens the setting's sheet. */
const press = (title: string) => { const b = rowEl(title).querySelector("button")!; b.focus(); fireEvent.click(b); return b; };
const search = (value: string) => fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), { target: { value } });
const dialog = (name: string) => within(screen.getByRole("dialog", { name }));
const stateOf = (title: string) => rowEl(title).querySelector(".lr-end")!;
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

  // It was one page of 70 settings, 12 screens long, and most of them said only "Windows default".
  it("opens on a tile for each group, and a group says what each of its settings is now", async () => {
    fast();
    await show(new DemoClient(), "demo-atlas", "windows");
    const tiles = within(screen.getByRole("list", { name: "Every setting" })).getAllByRole("button");
    expect(tiles.map((t) => t.querySelector("b")!.textContent)).toEqual(["Privacy and ads", "Start and taskbar", "File Explorer", "How Windows looks", "Mouse and keyboard", "System", "Sleep and power", "Network", "Performance", "Browsers", "Windows Update", "Apps that come with Windows", "About this Windows"]);
    expect(tiles[2].textContent).toContain("6 settings");
    expect(screen.queryByText("File extensions")).toBeNull();
    fireEvent.click(tiles[2]);
    await go("windows/explorer");
    await waitFor(() => expect(stateOf("File extensions").textContent).toBe("Hidden"));
    expect(stateOf("Full right-click menu").textContent).toBe("Short menu");
    expect(screen.queryByText("Windows Copilot")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Windows settings" }));
    await waitFor(() => expect(location.hash).toBe("#windows"));
  });

  it("says On, Off or who decides on every row, never only that it's the default", async () => {
    fast();
    await show(new DemoClient(), "demo-atlas", "windows/performance");
    await waitFor(() => expect(stateOf("SysMain (Superfetch)").textContent).toBe("On"));
    for (const to of ["windows/privacy", "windows/power", "windows/look"]) {
      await go(to);
      const rows = [...document.querySelectorAll(".lr-rows > li")];
      expect(rows.length).toBeGreaterThan(1);
      for (const li of rows) expect(li.querySelector(".lr-end")!.textContent).not.toMatch(/default|own setting|\bnow\b/i);
    }
    await go("windows/privacy");
    expect(stateOf("Windows Copilot").textContent).toBe("Windows decides");
  });

  // Laptop-only settings, Recall and policies Windows Pro ignores each had a Change button on a desktop.
  it("leaves out what can't do anything on this PC, and still finds it by searching, with why", async () => {
    fast();
    await show(new DemoClient(), "demo-atlas", "windows/look");
    await waitFor(() => expect(stateOf("Dark mode").textContent).toBeTruthy());
    expect(screen.queryByText("Battery percentage on the taskbar")).toBeNull();
    expect(screen.queryByText("Lock screen")).toBeNull();
    await go("windows");
    search("battery percentage");
    expect(stateOf("Battery percentage on the taskbar").textContent).toBe("Only for laptops");
    press("Battery percentage on the taskbar");
    expect((dialog("Battery percentage on the taskbar").getByRole("radio", { name: /^Shown/ }) as HTMLInputElement).disabled).toBe(true);
  });

  it("never shows the person what's written for the chat", async () => {
    await show(new DemoClient(), "demo-atlas", "windows/system");
    press("TRIM for SSDs");
    expect(dialog("TRIM for SSDs").getByText("Windows telling SSDs which space is free (TRIM), so they stay fast and wear evenly.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/DisableDeleteNotification first|offer on only/);
  });

  it("says a setting changed outside Rig in plain words", async () => {
    fast();
    const client = new DemoClient();
    const full = await client.readSettings("demo-atlas");
    Object.assign(client, { readSettings: async () => new Map([...full, ["fileExtensions", ["7"]]]) });
    await show(client);
    await waitFor(() => expect(stateOf("File extensions").textContent).toBe("Set outside Rig"));
  });

  it("opens a change in its own sheet: what it does, the risk and the undo first, the technical part closed", async () => {
    fast();
    await show();
    const opener = press("File extensions");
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
    press("File extensions");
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
    press("File extensions");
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
    await waitFor(() => expect(stateOf("File extensions").textContent).toBe("Hidden"));
  });

  // After Apply the first line read "HideFileExt 1 → 0", and after Undo the card had two Technical details.
  it("says what changed in the setting's own words, keeps the registry under Technical details, and has one Technical details after Undo", async () => {
    fast();
    await show();
    press("File extensions");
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
    press("File extensions");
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
    await show(new DemoClient(), "demo-pebble", "windows");
    search("hibernation");
    expect(stateOf("Hibernation").textContent).toBe("Not for laptops");
    press("Hibernation");
    const change = dialog("Hibernation");
    expect((change.getByRole("radio", { name: /^Off/ }) as HTMLInputElement).disabled).toBe(true);
    expect(change.getByText(/^Not for laptops, so Rig doesn't offer the change on this laptop\./)).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    await go("windows/updates");
    press("Update timing");
    expect((await dialog("Update timing").findAllByText(/driver/i)).length).toBeGreaterThan(0);
  });

  it("doesn't offer Game Bar recording on while a policy holds it off for everyone, and says how it goes back", async () => {
    fast();
    const client = new DemoClient();
    const full = await client.readSettings("demo-atlas");
    Object.assign(client, { readSettings: async () => new Map([...full, ["gameRecording", ["1", "1"]], ["own:gameRecording", ["0"]]]) });
    await show(client, "demo-atlas", "windows/performance");
    await waitFor(() => expect(stateOf("Game Bar recording").textContent).toBe("Off, set for everyone here"));
    press("Game Bar recording");
    const sheet = dialog("Game Bar recording");
    expect((sheet.getByRole("radio", { name: /^On/ }) as HTMLInputElement).disabled).toBe(true);
    expect(sheet.getByText("It's turned off for everyone who uses this PC. If Rig did that, undo it from Changes.")).toBeTruthy();
    expect(sheet.queryByRole("button", { name: /Read current|Apply|Show what runs/ })).toBeNull();
  });

  it("says who decides a policy on a PC a work or school manages, and offers no change to it", async () => {
    fast();
    const client = new DemoClient();
    (client as unknown as { pcs: Record<string, { facts: { managed?: string } }> }).pcs["demo-atlas"].facts.managed = "domain";
    await show(client, "demo-atlas", "windows");
    search("store apps in the background");
    expect(stateOf("Store apps in the background").textContent).toBe("Your work or school decides it");
    press("Store apps in the background");
    const sheet = dialog("Store apps in the background");
    expect(sheet.getByText("A work or school manages this PC, and this setting is theirs to change. Ask whoever manages it.")).toBeTruthy();
    for (const r of sheet.getAllByRole("radio")) expect((r as HTMLInputElement).disabled).toBe(true);
    expect(sheet.queryByRole("button", { name: /Read current|Apply|Change/ })).toBeNull();
  });

  // Fast startup needs hibernation, so with it off its own switch says On and does nothing.
  it("turns hibernation off, says how it goes back, and then says fast startup is off with it", async () => {
    fast();
    await show(undefined, undefined, "windows/power");
    press("Hibernation");
    const box = dialog("Hibernation");
    const card = await box.findByRole("region", { name: "Hibernation" });
    const off = await within(card).findByRole("button", { name: "Turn off" }) as HTMLButtonElement;
    await waitFor(() => expect(off.disabled).toBe(false));
    fireEvent.click(off);
    expect(within(card).getByText("Yes. Undo turns hibernation back on, the way Windows does it.")).toBeTruthy();
    await waitFor(() => expect(stateOf("Hibernation").textContent).toBe("Off"));
    expect(stateOf("Fast startup").textContent).toBe("Off while hibernation is off");
  });

  it("finds settings by any word in them, in every group", async () => {
    fast();
    await show(new DemoClient(), "demo-atlas", "windows");
    search("copilot");
    expect(screen.getByText("Windows Copilot")).toBeTruthy();
    expect(screen.queryByText("File extensions")).toBeNull();
    search("zzzz");
    expect(screen.getByText(/No setting matches/)).toBeTruthy();
  });

  it("offers no change where Rig can't read and make one", async () => {
    const client = new DemoClient();
    Object.assign(client, { readSettings: undefined });
    await show(client);
    expect(rowOf("File extensions").getByText("Not read")).toBeTruthy();
    press("File extensions");
    expect(dialog("File extensions").queryByRole("radio")).toBeNull();
    expect(dialog("File extensions").queryByRole("button", { name: /Apply|Turn/ })).toBeNull();
  });

  it("fills in each group as its part is read, with a quiet bar and no Reading now while the rest waits", async () => {
    fast();
    const client = new DemoClient();
    const full = await client.readSettings("demo-atlas");
    const privacyOnly = new Map([...full].filter(([id]) => RECIPES.find((r) => r.id === id)?.group === "privacy"));
    Object.assign(client, { readSettings: (_id: string, onPart?: (r: typeof full) => void) => { onPart?.(privacyOnly); return new Promise(() => {}); } });
    await show(client);
    const waiting = rowOf("File extensions");
    expect(waiting.queryByText("Reading…")).toBeNull();
    expect(waiting.getByText("Reading").className).toBe("sr-only");
    await go("windows/privacy");
    expect(stateOf("Windows Copilot").textContent).toBe("Windows decides");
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
    await go("windows/privacy");
    expect(stateOf("Windows Copilot").textContent).not.toBe("Not read");
  });

  it("lists the Store apps that come with Windows, offers Remove only for one that's installed, and removes it only once approved", async () => {
    fast();
    const client = await show(new DemoClient(), "demo-atlas", "windows/apps");
    expect(screen.getByText(/^Remove one you don't use\. Undo installs a fresh copy from the Store/)).toBeTruthy();
    await waitFor(() => expect(rowOf("Microsoft Clipchamp").getByText("Installed")).toBeTruthy());
    expect(rowOf("Microsoft Copilot").getByText("Not installed")).toBeTruthy();
    expect(rowOf("Microsoft Copilot").queryByRole("button")).toBeNull();
    const before = changesOf(client).length;
    press("Microsoft Clipchamp");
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
    expect(rowOf("Microsoft Clipchamp").queryByRole("button")).toBeNull();
  });

  it("offers to clear temp files with how much would go first, the strongest check, and no undo", async () => {
    fast();
    const client = await show(new DemoClient(), "demo-atlas", "windows/system");
    expect(rowOf("Your temp files").getByText(/haven't changed since before yesterday/)).toBeTruthy();
    const before = changesOf(client).length;
    press("Your temp files");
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
    await show(new DemoClient(), "demo-atlas", "windows");
    search("temp");
    expect(rowOf("Your temp files")).toBeTruthy();
    search("dark mode");
    expect(screen.queryByText("Your temp files")).toBeNull();
  });

  it("offers a set as the steps this computer still needs, each on its own card, and undoes the set's changes together", async () => {
    fast();
    const client = await show(new DemoClient(), "demo-atlas", "windows");
    await waitFor(() => expect(stateOf("The usual changes").textContent).toMatch(/^\d to change$/));
    const count = Number(stateOf("The usual changes").textContent!.charAt(0));
    expect(count).toBeGreaterThan(1);
    const before = changesOf(client).length;
    press("The usual changes");
    const cards = within(dialog("The usual changes").getByRole("group", { name: "The usual changes" }));
    expect(cards.getAllByText(new RegExp(`^1 of ${count}$`)).length).toBe(1);
    expect(changesOf(client)).toHaveLength(before);
    const apply = (await cards.findAllByRole("button", { name: /^(Apply|Turn on|Turn off)$/ }))[0] as HTMLButtonElement;
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    await waitFor(() => expect(changesOf(client)).toHaveLength(before + 1));
    expect(changesOf(client)[0].why).toBe("You chose “The usual changes” on the Windows settings page.");
    // The set says one fewer is left, and its sheet undoes what it made.
    await waitFor(() => expect(stateOf("The usual changes").textContent).toBe(`${count - 1} to change`));
    fireEvent.click(await dialog("The usual changes").findByRole("button", { name: "Undo The usual changes" }));
    await waitFor(() => expect(changesOf(client)[0].status).toBe("undone"));
  });

  // The same set was one line a change on Tune and a full card a change here, and only the full card said what it does.
  it("shows a set the way Tune shows it: a short row a change, with what it does", async () => {
    fast();
    const rowsOf = async (name: string) => {
      const set = within(await screen.findByRole("group", { name }));
      await waitFor(() => expect(set.queryByText("Not read yet")).toBeNull());
      return set.getAllByRole("region").map((r) => r.querySelector(".cc-row-text")!.textContent!);
    };
    await show(new DemoClient(), "demo-atlas", "windows");
    await waitFor(() => expect(stateOf("Stop background apps").textContent).toBe("3 to change"));
    press("Stop background apps");
    const here = await rowsOf("Stop background apps");
    expect(here).toHaveLength(3);
    expect(here[0]).toContain("Edge opens a little slower, and will say it's managed by your organization.");
    fireEvent.keyDown(document, { key: "Escape" });
    await act(async () => { location.hash = "tune"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    await screen.findByRole("heading", { level: 1, name: "Tune" });
    press("Stop background apps");
    expect(await rowsOf("Stop background apps")).toEqual(here);
  });

  it("shows what runs before a set's change that sets more than one value can be applied", async () => {
    fast();
    const client = await show(new DemoClient(), "demo-atlas", "windows");
    const applied = vi.spyOn(client, "applyStep");
    await waitFor(() => expect(stateOf("The usual changes").textContent).toMatch(/to change$/));
    press("The usual changes");
    const row = within(await screen.findByRole("region", { name: "Telemetry service" }));
    const review = await row.findByRole("button", { name: "Review" });
    expect(row.queryByRole("button", { name: "Apply" })).toBeNull();
    fireEvent.click(review);
    expect(row.getByText("How risky")).toBeTruthy();
    const apply = row.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    await waitFor(() => expect(applied).toHaveBeenCalledTimes(1));
  });

  it("offers the settings made on another of your computers, as a set to make here", async () => {
    fast();
    const client = await show();
    press("File extensions");
    const change = dialog("File extensions");
    fireEvent.click(change.getByRole("radio", { name: /^Show/ }));
    const apply = await within(change.getByRole("region", { name: "File extensions" })).findByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    await waitFor(() => expect(changesOf(client)[0].why).toBe("You chose this on the Windows settings page."));
    cleanup();
    await show(client, "demo-pebble", "windows");
    const name = (await client.machines()).find((p) => p.id === "demo-atlas")!.name;
    await screen.findByText(`Your settings from ${name}`, { selector: ".lr-what b" });
    await waitFor(() => expect(rowOf(`Your settings from ${name}`).getByText(/^\d to change$/)).toBeTruthy());
    expect(rowOf(`Your settings from ${name}`).getByText(/\bFile extensions\b/)).toBeTruthy();
    press(`Your settings from ${name}`);
    const cards = dialog(`Your settings from ${name}`);
    expect(await cards.findByText(/Shows file extensions/)).toBeTruthy();
    expect(changesOf(client, "demo-pebble").some((c) => c.why.includes("Your settings from"))).toBe(false);
  }, 15000);
});
