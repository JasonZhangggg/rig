// Settings: reached from the account menu and Ctrl K, temperatures in the
// chosen unit everywhere, the data download, account deletion and starting
// with Windows.
import { seedClassicHome } from "./classic-home";
import rootPackage from "../../../package.json";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { partSources, type DataExport, type ProbeSpec, type RecorderStatus } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

async function open(route: string) {
  await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); });
}

/** Picks a section from the Settings sidebar and returns it. */
async function section(name: string) {
  const nav = await screen.findByRole("navigation", { name: "Settings sections" });
  fireEvent.click(within(nav).getByRole("button", { name }));
  return screen.findByRole("region", { name });
}

describe("Settings", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); seedClassicHome(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it("opens from the account menu and shows the demo account, without deleting it", async () => {
    render(<RigApp client={new DemoClient()} />);
    const side = await screen.findByRole("navigation", { name: "Main" });
    fireEvent.click(await within(side).findByRole("button", { name: /^You .*account menu$/ }));
    fireEvent.click(within(side).getByRole("menuitem", { name: "Settings" }));
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const main = await screen.findByRole("main");
    // It opens on the first section, and only that one.
    expect(await within(main).findByRole("heading", { level: 1, name: "Appearance" })).toBeTruthy();
    expect(within(main).getAllByRole("region").map((x) => x.id)).toEqual(["settings-appearance"]);
    await section("Account");
    expect(within(main).getByText("demo@rig.app")).toBeTruthy();
    expect(within(main).getByText(/demo account, so it can't be deleted/)).toBeTruthy();
    // A quiet line says so; there's no washed-out red Delete that can't be pressed, since red means a real problem.
    expect(within(main).queryByRole("button", { name: /Delete/ })).toBeNull();
    expect(within(main).queryByRole("switch", { name: /Start Rig with Windows/ })).toBeNull();
  });

  it("credits who the part figures come from, with their terms", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("settings");
    const about = within(await section("About"));
    fireEvent.click(about.getByRole("button", { name: /Where the part figures come from/ }));
    const links = about.getAllByRole("link").map((a) => a.getAttribute("href"));
    for (const s of partSources()) expect(links, s.name).toContain(s.url);
    expect(links).toContain("https://creativecommons.org/licenses/by-sa/4.0/");
    expect(about.getByText(/adapted from these pages/)).toBeTruthy();
    for (const name of ["linuxhw/EDID", "The PCI ID Repository", "GeForce 30 series"]) expect(about.getByText(name)).toBeTruthy();
  });

  // Settings had a column of section names, each with a line ("How Rig's AI runs on this device."), beside the
  // settings: three columns with the sidebar. Now each name titles its section, a line under it only where it helps.
  it("titles each section with its name, a line under it only where the settings don't say it", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("settings");
    const appearance = within(await screen.findByRole("region", { name: "Appearance" }));
    expect(appearance.getByText("Saved on this device.")).toBeTruthy();
    expect(screen.queryByText("How temperatures show on every screen.")).toBeNull();
    await section("Units");
    expect(screen.queryByText("How temperatures show on every screen.")).toBeNull();
    await section("Notifications");
    expect(screen.queryByText("Which problems Rig alerts you about on this device.")).toBeNull();
    await section("Account");
    expect(screen.queryByText("Who's signed in.")).toBeNull();
  });

  // Every section sat on one page four screens long, though the sidebar listed them.
  it("shows one section at a time, picked in the sidebar, with the keyboard on its name", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("settings");
    await screen.findByRole("region", { name: "Appearance" });
    expect(screen.queryByRole("region", { name: "Notifications" })).toBeNull();
    const notes = await section("Notifications");
    expect(location.hash).toBe("#settings/notifications");
    expect(screen.queryByRole("region", { name: "Appearance" })).toBeNull();
    expect(document.activeElement).toBe(within(notes).getByRole("heading", { level: 1, name: "Notifications" }));
    expect(screen.getByRole("navigation", { name: "Settings sections" }).querySelector('[aria-current="location"]')?.textContent).toBe("Notifications");
  });

  it("opens on the section in its address", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("settings/data");
    expect(await screen.findByRole("region", { name: "Your data" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Appearance" })).toBeNull();
  });

  it("swaps the sidebar for its sections while open, marks the one picked, and goes back to the page before", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("logs");
    await open("settings");
    const side = within(await screen.findByRole("navigation", { name: "Main" }));
    // The app's own pages make way for Settings' sections, under small labels.
    expect(side.queryByRole("link", { name: /^Home/ })).toBeNull();
    const nav = within(side.getByRole("navigation", { name: "Settings sections" }));
    expect(nav.getAllByRole("button").map((b) => b.textContent)).toEqual(["Appearance", "Units", "Notifications", "Permissions", "Account", "Your data", "About"]);
    expect(nav.getByText("Preferences")).toBeTruthy();
    fireEvent.click(nav.getByRole("button", { name: "Notifications" }));
    await waitFor(() => expect(nav.getByRole("button", { name: "Notifications" }).getAttribute("aria-current")).toBe("location"));
    expect(nav.getByRole("button", { name: "Appearance" }).getAttribute("aria-current")).toBeNull();
    // Search stays where it was, and the account under it.
    expect(side.getByRole("button", { name: /Search or ask/ })).toBeTruthy();
    expect(side.getByRole("button", { name: /^You .*account menu$/ })).toBeTruthy();
    const back = side.getByRole("link", { name: "Back to app" });
    expect(back.getAttribute("href")).toBe("#logs");
    await open("logs");
    expect(await side.findByRole("link", { name: /^Home/ })).toBeTruthy();
    expect(side.queryByRole("navigation", { name: "Settings sections" })).toBeNull();
  });

  it("opens with Ctrl comma, and the account menu says so", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    fireEvent.click(screen.getByRole("button", { name: /^You .*account menu$/ }));
    expect(screen.getByRole("menuitem", { name: "Settings" }).getAttribute("aria-keyshortcuts")).toBe("Control+Comma");
    fireEvent.keyDown(window, { key: ",", ctrlKey: true });
    await waitFor(() => expect(location.hash).toBe("#settings"));
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    expect(await screen.findByRole("heading", { level: 1, name: "Appearance" })).toBeTruthy();
  });

  it("is found by Ctrl K search", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    fireEvent.change(await screen.findByRole("textbox", { name: "Search" }), { target: { value: "fahrenheit" } });
    fireEvent.click(await screen.findByRole("button", { name: /^Units/ }));
    await waitFor(() => expect(location.hash).toBe("#settings/units"));
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    expect(await screen.findByRole("group", { name: "Temperatures" })).toBeTruthy();
  });

  it("shows temperatures in °F everywhere once picked, and remembers it", async () => {
    const { unmount } = render(<RigApp client={new DemoClient()} />);
    await open("settings");
    await section("Units");
    fireEvent.click(within(await screen.findByRole("group", { name: "Temperatures" })).getByRole("button", { name: "°F" }));
    expect(localStorage.getItem("rig.tempUnit")).toBe("f");

    await open("pc");
    const main = await screen.findByRole("main");
    await screen.findByRole("list", { name: "Parts" });
    expect(main.textContent).not.toMatch(/°C/);
    // A part's limits are facts, in the unit picked too.
    await open("pc/cpu");
    await waitFor(() => expect(main.textContent).toMatch(/\d+°F/), { timeout: 5000 });
    expect(main.textContent).not.toMatch(/°C/);
    await open("history");
    await waitFor(() => expect(within(screen.getByRole("region", { name: "Parts" })).getAllByRole("button")[0].textContent).toMatch(/\d+°F/));
    expect(screen.getByRole("main").textContent).not.toMatch(/°C/);
    await open("overview");
    await screen.findByText(/each day, °F, limit \d+°$/);

    unmount();
    render(<RigApp client={new DemoClient()} />);
    await open("settings");
    await section("Units");
    expect(within(await screen.findByRole("group", { name: "Temperatures" })).getByRole("button", { name: "°F" }).getAttribute("aria-pressed")).toBe("true");
  }, 20_000);

  // The line sat apart from the section's title, pulled up under it with a negative margin, and broke onto a second line
  // for one word. It's the section's own line now, one short sentence, under its title like Appearance's.
  it("says in the Rig app, under Notifications' title, that these alerts also arrive as Windows notifications", async () => {
    render(<RigApp client={Object.assign(new DemoClient(), { kind: "desktop" as const })} />);
    await screen.findByText(/Things to look at/i);
    await open("settings");
    const notes = await section("Notifications");
    const line = within(notes).getByText("Shown on Home, and as Windows notifications while Rig is in the background.");
    expect(line.previousElementSibling).toBe(within(notes).getByRole("heading", { level: 1, name: "Notifications" }));
  });

  // The live reading in the Units line ticks (79°C, 77°C, 76°C) and rewrapped the words around it at narrow widths.
  it("gives the live temperature in Units figures of one width, so the line holds still as it changes", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("settings");
    const units = within(await section("Units"));
    const reading = units.getByText(/^\d+°C$/);
    expect(reading.classList.contains("num")).toBe(true);
    expect(reading.parentElement!.textContent).toMatch(/is at \d+°C right now\. Saved on this device\.$/);
  });

  it("has a Notifications section with a switch for each kind of alert, found by searching for alerts", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    fireEvent.change(await screen.findByRole("textbox", { name: "Search" }), { target: { value: "alerts" } });
    fireEvent.click(await screen.findByRole("button", { name: /^Notifications/ }));
    await waitFor(() => expect(location.hash).toBe("#settings/notifications"));
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const section = within(await screen.findByRole("region", { name: "Notifications" }));
    expect(section.getAllByRole("switch")).toHaveLength(9);
    // The line over the switches says what they are and where they show, in a sentence.
    expect(section.getByText("Shown on Home, and sent by the Rig app on each PC as Windows notifications.")).toBeTruthy();
    // What sets each one off is a short line on screen under its name, not a tooltip that touch can't reach.
    expect(section.getByText("Less than a tenth of it is free.")).toBeTruthy();
    expect(section.getByText("Processor or graphics card at its limit for 2 minutes.")).toBeTruthy();
    expect(section.getByText(/^When a recording on this PC is done\.$/)).toBeTruthy();
    expect(section.queryAllByTitle(/./)).toHaveLength(0);
    fireEvent.click(section.getByRole("switch", { name: /A drive is nearly full/ }));
    expect(JSON.parse(localStorage.getItem("rig.alerts.off")!)).toEqual(["drive-full"]);
    const recording = section.getByRole("switch", { name: "A recording finished" });
    expect(recording.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(recording);
    expect(localStorage.getItem("rig.notify.recordingDone")).toBe("off");
    expect(recording.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("navigation", { name: /settings/i }).textContent).toContain("Notifications");
  });

  it("downloads the account's data as a JSON file", async () => {
    let saved: Blob | null = null;
    URL.createObjectURL = vi.fn((b: Blob) => { saved = b; return "blob:rig"; });
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<RigApp client={new DemoClient()} />);
    await open("settings");
    const data = await section("Your data");
    const download = within(data).getByRole("button", { name: "Download my data" });
    expect(download.textContent).toBe("Download");
    fireEvent.click(download);
    // The demo builds a month of history for the file: about half a second here, longer on a busy CI runner.
    await screen.findByText(/^Saved rig-data-\d{4}-\d{2}-\d{2}\.json\.$/, {}, { timeout: 10000 });
    expect(click).toHaveBeenCalledTimes(1);
    const text = await new Promise<string>((done) => { const r = new FileReader(); r.onload = () => done(r.result as string); r.readAsText(saved!); });
    const out = JSON.parse(text) as DataExport;
    expect(out.format).toBe("rig-export/1");
    expect(out.machines.map((m) => m.name)).toEqual(["Atlas", "Comet", "Pebble"]);
    expect(out.machines[0].history.length).toBeGreaterThan(100);
    expect(out.machines[0].recordings[0].samples.length).toBeGreaterThan(10);
    expect(out.machines[0].events.length).toBeGreaterThan(0);
  }, 15000);

  // The list of sections is behind the menu on a phone, so the page has its own way to the others.
  it("goes to any section from a picker over it on a phone", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("max-width: 760px"), media: q, addEventListener() {}, removeEventListener() {} }));
    try {
      render(<RigApp client={new DemoClient()} />);
      await screen.findByText(/Things to look at/i);
      await open("settings");
      const pick = await screen.findByRole("combobox", { name: "Section" }) as HTMLSelectElement;
      expect([...pick.options].map((o) => o.text)).toEqual(["Appearance", "Units", "Notifications", "Permissions", "Account", "Your data", "About"]);
      fireEvent.change(pick, { target: { value: "units" } });
      expect(await screen.findByRole("region", { name: "Units" })).toBeTruthy();
      expect(pick.value).toBe("units");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // Seven blocks of program names took almost a screen of Permissions.
  it("names the kinds of apps Rig never touches in one row, and every program in its sheet", async () => {
    render(<RigApp client={new DemoClient()} />);
    await open("settings");
    const perm = within(await section("Permissions"));
    expect(perm.queryByText(/chrome\.exe/)).toBeNull();
    fireEvent.click(perm.getByRole("button", { name: /^Apps Rig never touches.*password managers/ }));
    const all = within(screen.getByRole("dialog", { name: "Apps Rig never touches" }));
    expect(all.getByText(/chrome\.exe, msedge\.exe/)).toBeTruthy();
    expect(all.getByText("Password managers")).toBeTruthy();
  });

  it("says On or Off beside each switch and makes each choice a full target, the picked one bold", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const css = readFileSync(join(__dirname, "../src/styles/pages/settings.css"), "utf8");
    expect(css).toMatch(/\.set-page \.switch\.set-toggle::before \{[^}]*content: "Off"/);
    expect(css).toMatch(/\.set-page \.switch\.set-toggle\[aria-checked="true"\]::before \{[^}]*content: "On"/);
    expect(css).toMatch(/\.set-page \.switch\.set-toggle\[aria-checked="true"\] i \{ background: var\(--accent\); \}/);
    // Each choice a full target, the picked one bolder as well as underlined.
    expect(css).toMatch(/\.set-control \.seg button \{[^}]*min-width: 44px/);
    expect(css).toMatch(/\.set-control \.seg button\[aria-pressed="true"\] \{[^}]*font-weight: 600/);
  });

  it("deletes an account only after DELETE is typed", async () => {
    const client = new DemoClient();
    const deleteAccount = vi.fn(async () => {});
    Object.assign(client, { kind: "web", deleteAccount, account: async () => ({ id: "u1", name: "Jo", email: "jo@example.com" }) });
    render(<RigApp client={client} />);
    await open("settings");
    await section("Account");
    const del = await screen.findByRole("button", { name: "Delete account…" });
    expect(del.textContent).toBe("Delete…");
    fireEvent.click(del);
    const box = screen.getByRole("group", { name: "Delete your account?" });
    expect(within(box).getByText(/All 4 PCs on it, with their recorded history/)).toBeTruthy();
    expect(within(box).getByRole("link", { name: "Download my data" }).getAttribute("href")).toBe("#settings/data");
    const go = within(box).getByRole("button", { name: "Delete my account" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    const input = within(box).getByLabelText("Type DELETE to confirm");
    fireEvent.change(input, { target: { value: "delete" } });
    expect(go.disabled).toBe(true);
    fireEvent.click(go);
    expect(deleteAccount).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "DELETE" } });
    expect(go.disabled).toBe(false);
    fireEvent.click(go);
    await waitFor(() => expect(deleteAccount).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(location.hash).toBe("#signin"));
  });

  it("says nothing was removed when deleting fails", async () => {
    const client = new DemoClient();
    Object.assign(client, { kind: "web", deleteAccount: async () => { throw new Error("The server didn't answer."); } });
    render(<RigApp client={client} />);
    await open("settings");
    await section("Account");
    fireEvent.click(await screen.findByRole("button", { name: "Delete account…" }));
    fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), { target: { value: "DELETE" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Rig couldn't delete the account, so nothing was removed. The server didn't answer. Check your internet connection and try again.");
  });

  it("turns starting with Windows on in the desktop app", async () => {
    const set = vi.fn(async () => {});
    render(<RigApp client={new DemoClient()} host={{ autostart: { get: async () => false, set } }} />);
    await open("settings");
    await section("App");
    const sw = await screen.findByRole("switch", { name: /Start Rig with Windows/ });
    await waitFor(() => expect(sw.getAttribute("aria-disabled")).toBe("false"));
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    expect(set).toHaveBeenCalledWith(true);
    await waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("true"));
  });

  // Start Rig with Windows used to show Off for a moment while its real value loaded, then jump to On.
  it("shows starting with Windows as loading, not as Off, until Windows answers", async () => {
    let answer!: (v: boolean) => void;
    const get = () => new Promise<boolean>((r) => { answer = r; });
    render(<RigApp client={new DemoClient()} host={{ autostart: { get, set: async () => {} } }} />);
    await open("settings");
    await section("App");
    const sw = await screen.findByRole("switch", { name: /Start Rig with Windows/ });
    expect(sw.getAttribute("aria-checked")).toBeNull();
    expect(sw.getAttribute("aria-busy")).toBe("true");
    expect(sw.getAttribute("aria-disabled")).toBe("true");
    await act(async () => answer(true));
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(sw.getAttribute("aria-busy")).toBeNull();
    expect(sw.getAttribute("aria-disabled")).toBe("false");
  });

  // The App section's switches once kept the filled, rounded look of an old switch panel, so two rows
  // stood out as grey boxes of different widths. Every switch on Settings is a plain row's control.
  it("shows the App section's switches as plain rows, like every other setting", async () => {
    const status: RecorderStatus = { supported: true, service: "running", mine: "S-1", probes: { list: [] } };
    const recorder = { status: async () => status, set: async () => {}, probes: async () => [] as ProbeSpec[], approveAdmin: async () => [] as ProbeSpec[] };
    render(<RigApp client={new DemoClient()} host={{ autostart: { get: async () => false, set: async () => {} }, recorder }} />);
    await open("settings");
    const app = within(await section("App"));
    for (const name of ["Start Rig with Windows", "Background log"]) {
      const sw = await app.findByRole("switch", { name });
      expect(sw.className).toBe("switch set-toggle");
      expect(sw.textContent).toBe("");
      expect(sw.closest(".set-row")?.textContent).toContain(name);
    }
  });

  it("shows the version from the root package.json, and on desktop the server it signs in to", async () => {
    const { version } = rootPackage;
    const { unmount } = render(<RigApp client={new DemoClient()} />);
    await open("settings");
    const about = await section("About");
    expect(within(about).getByText(`Rig ${version}`)).toBeTruthy();
    expect(within(about).queryByText("Server")).toBeNull();
    unmount();

    render(<RigApp client={new DemoClient()} host={{ server: "https://rig.example.com/api" }} />);
    await open("settings");
    const folded = await section("About");
    expect(within(folded).getByText("Signs in and syncs with https://rig.example.com/api")).toBeTruthy();
  });

  it("says where Rig.log is when Windows won't open its folder", async () => {
    render(<RigApp client={new DemoClient()} host={{ openLogs: () => Promise.reject(new Error("no explorer")) }} />);
    await open("settings");
    const about = await section("About");
    fireEvent.click(within(about).getByRole("button", { name: "Open logs folder" }));
    expect(await screen.findByText(/Couldn't open the logs folder\. Rig\.log is in %LOCALAPPDATA%\\app\.rig\.desktop\\logs\./)).toBeTruthy();
  });

  it("finds the version in Ctrl K search", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    fireEvent.change(await screen.findByRole("textbox", { name: "Search" }), { target: { value: "version" } });
    fireEvent.click(await screen.findByRole("button", { name: /^About In Settings/ }));
    await waitFor(() => expect(location.hash).toBe("#settings/about"));
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const about = await screen.findByRole("region", { name: "About" });
    expect(within(about).getByText(/^Rig \d/)).toBeTruthy();
  });

  it("puts the settings people change most first, and the rarely needed ones at the end", async () => {
    render(<RigApp client={new DemoClient()} />);
    await open("settings");
    await screen.findByRole("region", { name: "Appearance" });
    const nav = within(screen.getByRole("navigation", { name: "Settings sections" }));
    expect(nav.getAllByRole("button").map((b) => b.textContent).slice(0, 5)).toEqual(["Appearance", "Units", "Notifications", "Permissions", "Account"]);
    const about = await section("About");
    expect(within(about).getByText(/^Rig \d/)).toBeTruthy();
  });
});
