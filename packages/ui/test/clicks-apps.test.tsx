// Every press docs/clicks.md lists for Performance's Apps: apps, their windows and processes, services, startup apps and a
// column's heading, by the pointer, the menu and the keyboard, and what each app used before now.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Step } from "@rig/core";
import { DemoClient } from "@rig/core/demo";

vi.mock("../src/scene", () => ({
  createScene: (_el: HTMLElement, { onSelect }: { onSelect: (id: string | null) => void }) =>
    new Proxy({}, { get: (_t, key) => (key === "select" ? onSelect : () => {}) }),
}));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

let pace = 1;
const written = vi.fn(async (_text: string) => {}), opened: string[] = [];
beforeEach(() => {
  location.hash = ""; localStorage.clear(); written.mockClear(); opened.length = 0;
  window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {};
  Object.defineProperty(navigator, "clipboard", { value: { writeText: written }, configurable: true });
  pace = DemoClient.pace; DemoClient.pace = 0;
});
/** A link that opens outside Rig, as it's pressed. */
const outside = (e: Event) => { const a = (e.target as Element).closest?.("a[target=_blank]") as HTMLAnchorElement | null; if (a) { opened.push(a.href); e.preventDefault(); } };
document.addEventListener("click", outside);
afterEach(() => { cleanup(); DemoClient.pace = pace; });

async function open(view = "Apps", client = new DemoClient()) {
  location.hash = "running";
  render(<RigApp client={client} />);
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  await screen.findByRole("treegrid", { name: "Apps" }, { timeout: 4000 });
  if (view !== "Apps") { fireEvent.click(within(screen.getByRole("group", { name: "Show" })).getByRole("button", { name: view })); await screen.findByRole("treegrid", { name: view === "Startup" ? "Startup apps" : view }, { timeout: 4000 }); }
  return client;
}
const key = (k: string) => document.querySelector<HTMLElement>(`tr[data-key="${k}"]`)!;
const right = (el: Element) => { fireEvent.contextMenu(el, { button: 2, clientX: 5, clientY: 5 }); return items(); };
const items = (menu: HTMLElement = screen.getAllByRole("menu").at(-1)!) => [...menu.querySelectorAll<HTMLElement>(":scope > [role^=menuitem]")];
const words = (list: HTMLElement[]) => list.map((i) => i.querySelector(".sh-text")!.firstChild!.textContent);
const press = (name: string) => fireEvent.click(items().find((i) => i.querySelector(".sh-text")!.firstChild!.textContent === name)!);
const dialog = async (name: string | RegExp) => within(await screen.findByRole("dialog", { name }, { timeout: 4000 }));
const card = (name: string) => screen.findByRole("region", { name }, { timeout: 4000 });
const rows = () => [...document.querySelectorAll<HTMLElement>("tr[data-key]")].map((r) => r.dataset.key!);
const head = (name: RegExp) => screen.getByRole("columnheader", { name });

describe("an app", () => {
  it("opens its details on a click anywhere on its row, drawing the number that was pressed", async () => {
    await open();
    fireEvent.click(key("chrome.exe").querySelector('[data-col="memory"]')!);
    const d = await dialog("Google Chrome"), uses = within(d.getByRole("group", { name: "What it uses now" }));
    expect(uses.getByRole("button", { name: /^Memory/ }).getAttribute("aria-pressed")).toBe("true");
    expect(d.getByRole("region", { name: "2 windows" }).textContent).toContain("Inbox - Gmail");
    const procs = within(d.getByRole("region", { name: "8 processes" })).getAllByRole("button");
    expect(procs[0].textContent).toMatch(/PID 5208[\d.,]* [MG]B$/);
    expect(await d.findByText("Google LLC")).toBeTruthy();
    // Each of its figures draws itself, and a process has details of its own with the way back.
    fireEvent.click(uses.getByRole("button", { name: /^Network/ }));
    expect(uses.getByRole("button", { name: /^Network/ }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(d.getByRole("region", { name: "8 processes" })).getAllByRole("button")[0]);
    await screen.findByText("PID 5240");
    const p = await dialog("Google Chrome");
    expect(await p.findByText(/--type=renderer/)).toBeTruthy();
    expect(p.getByRole("region", { name: "3 connections" }).textContent).toContain("203.0.113.18:443");
    fireEvent.click(p.getByRole("button", { name: "chrome.exe" }));
    expect(await screen.findByText("PID 5208")).toBeTruthy();
  }, 20_000);

  it("isn't closed again by the second press of a double click", async () => {
    await open();
    fireEvent.click(key("discord.exe"));
    await dialog("Discord");
    const scrim = document.querySelector(".detail-scrim")!;
    fireEvent.mouseDown(scrim, { detail: 2 });
    expect(screen.getByRole("dialog", { name: "Discord" })).toBeTruthy();
    fireEvent.mouseDown(scrim, { detail: 1 });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  }, 20_000);

  it("lists everything it can do on a right click and behind its ⋯, what can lose work last", async () => {
    await open();
    const all = ["Switch to", "Close…", "Pause…", "Efficiency mode…", "Priority", "Processor cores", "See its processes", "Open file location", "Search online", "Properties", "Startup setting", "Copy", "End…"];
    expect(words(right(key("discord.exe")))).toEqual(all);
    expect(items().at(-1)!.className).toBe("is-danger");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    fireEvent.click(within(key("discord.exe")).getByRole("button", { name: "More for Discord" }));
    expect(words(items())).toEqual(all);
  }, 20_000);

  it("acts at once where nothing changes: Switch to, its file, its properties, a search and a copy", async () => {
    const client = await open(), show = vi.spyOn(client, "showApp");
    for (const [name, what] of [["Switch to", "front"], ["Open file location", "folder"], ["Properties", "properties"]] as const) {
      right(key("discord.exe")); press(name);
      expect(show).toHaveBeenLastCalledWith("demo-atlas", what, 3388);
    }
    right(key("discord.exe")); press("Search online");
    expect(decodeURIComponent(opened[0])).toBe("https://www.google.com/search?q=Discord.exe Discord Inc.");
    right(key("discord.exe")); press("Copy");
    expect(written.mock.lastCall![0]).toMatch(/^Discord\t[\d.]+%\t1%\t\d+ MB\t12 KB\/s\t64 KB\/s$/);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Run a new task" }));
    expect(show).toHaveBeenLastCalledWith("demo-atlas", "run", undefined);
  }, 20_000);

  it("asks on Rig's card for everything that changes it, and Not now puts the menu's card away", async () => {
    await open();
    for (const [name, title] of [["Close…", "Close Discord"], ["Pause…", "Pause Discord"], ["Efficiency mode…", "Turn on efficiency mode for Discord"], ["End…", "End Discord"]]) {
      right(key("discord.exe")); press(name);
      fireEvent.click(await within(await card(title)).findByRole("button", { name: "Not now" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
  }, 30_000);

  it("picks a priority from beside the menu, ticked at the one it has, and says what High can do", async () => {
    await open();
    right(key("discord.exe")); press("Priority");
    await waitFor(() => expect(screen.getAllByRole("menu")).toHaveLength(2));
    expect(words(items())).toEqual(["High…", "Above normal…", "Normal…", "Below normal…", "Idle…"]);
    expect(items().find((i) => i.getAttribute("aria-checked") === "true")!.textContent).toBe("Normal…");
    expect(items()[0].textContent).toContain("can make other apps stutter");
    press("High…");
    const c = within(await card("Change Discord's priority"));
    expect(await c.findByText("At High, it can make your other apps stutter.")).toBeTruthy();
  }, 20_000);

  it("chooses its cores with a tick each, in its details", async () => {
    await open();
    right(key("discord.exe")); press("Processor cores");
    await waitFor(() => expect(words(items())).toEqual(["All 16…", "Choose cores"]));
    press("Choose cores");
    const d = await dialog("Discord"), ticks = async () => within(await d.findByRole("group", { name: "Cores it may use" })).getAllByRole("checkbox");
    expect(await ticks()).toHaveLength(16);
    for (const t of (await ticks()).slice(8)) fireEvent.click(t);
    fireEvent.click(d.getByRole("button", { name: "Use these…" }));
    const c = within(await card("Choose the cores Discord uses"));
    await waitFor(() => expect(c.getByRole("list", { name: "What changes" }).textContent).toBe("Cores:all 16→ changed to 0-7"));
  }, 20_000);

  it("opens to its windows and processes from its arrow, the menu, and Right and Left", async () => {
    await open();
    const chrome = () => key("chrome.exe");
    expect(chrome().getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(within(chrome()).getByRole("button", { name: "Show what's in Google Chrome" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Inbox - Gmail - Google Chrome").closest("tr")!.getAttribute("aria-level")).toBe("2");
    expect(rows()).toContain("pid:5240");
    act(() => chrome().focus());
    fireEvent.keyDown(chrome(), { key: "ArrowRight" });
    expect(document.activeElement).not.toBe(chrome());
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(chrome());
    fireEvent.keyDown(chrome(), { key: "ArrowLeft" });
    expect(rows()).not.toContain("pid:5240");
    right(chrome()); press("See its processes");
    expect(words(right(screen.getByText("Inbox - Gmail - Google Chrome").closest("tr")!))).toEqual(["Switch to Google Chrome", "Copy its title"]);
  }, 20_000);

  it("greys End with why for part of Windows and Rig, and offers File Explorer's restart", async () => {
    await open();
    const end = (k: string) => right(key(k)).at(-1)!;
    expect(end("dwm.exe").textContent).toBe("EndPart of Windows");
    expect(end("dwm.exe").getAttribute("aria-disabled")).toBe("true");
    expect(end("rig.exe").textContent).toBe("EndThis is Rig");
    expect(end("nvdisplay.container.exe").textContent).toBe("EndIt's a Windows service");
    expect(end("explorer.exe").textContent).toBe("Restart File Explorer…");
    right(key("nvdisplay.container.exe")); press("See its services");
    await waitFor(() => expect(rows()).toEqual(["service:NVDisplay.ContainerLocalSystem"]));
  }, 20_000);

  it("works from the keyboard: arrows, a letter, Enter, Delete, Ctrl+C", async () => {
    await open();
    act(() => key("excel.exe").focus());
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(key("handbrake.exe"));
    fireEvent.keyDown(document.activeElement!, { key: "s" });
    expect(["spotify.exe", "steam.exe", "svchost.exe"]).toContain((document.activeElement as HTMLElement).dataset.key);
    act(() => key("discord.exe").focus());
    fireEvent.keyDown(document.activeElement!, { key: "c", ctrlKey: true });
    expect(written.mock.lastCall![0]).toMatch(/^Discord\t/);
    fireEvent.keyDown(document.activeElement!, { key: "Delete" });
    await card("End Discord");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Delete on what Rig leaves alone does nothing.
    act(() => key("dwm.exe").focus());
    fireEvent.keyDown(document.activeElement!, { key: "Delete" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    await dialog("Desktop Window Manager");
  }, 20_000);
});

describe("the find box", () => {
  it("takes Ctrl+F, narrows by program, publisher, window or process ID, and Esc clears it", async () => {
    await open();
    fireEvent.keyDown(document, { key: "f", ctrlKey: true });
    const box = document.activeElement as HTMLInputElement;
    expect(box.placeholder).toBe("Find an app");
    const only = (q: string) => { fireEvent.change(box, { target: { value: q } }); return rows(); };
    expect(only("valve")).toEqual(["steam.exe"]);
    expect(only("budget 2027")).toEqual(["excel.exe"]);
    // A process's own number shows that process under its app.
    expect(only("5240")).toEqual(expect.arrayContaining(["chrome.exe", "pid:5240"]));
    expect(rows()).not.toContain("pid:5266");
    expect(only("zzz")).toEqual([]);
    expect(screen.getByText("Nothing running is called that.")).toBeTruthy();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(box.value).toBe("");
    expect(rows().length).toBeGreaterThan(10);
  }, 20_000);
});

describe("a column's heading", () => {
  it("sorts on a click and turns round on the next, by name too", async () => {
    await open();
    const drives = () => within(head(/Drives$/)).getByRole("button");
    fireEvent.click(drives());
    expect(head(/Drives$/).getAttribute("aria-sort")).toBe("descending");
    expect(rows().slice(0, 2)).toEqual(["excel.exe", "handbrake.exe"]);
    fireEvent.click(drives());
    expect(head(/Drives$/).getAttribute("aria-sort")).toBe("ascending");
    fireEvent.click(within(head(/Name$/)).getByRole("button"));
    expect(rows().slice(0, 4)).toEqual(["excel.exe", "discord.exe", "chrome.exe", "handbrake.exe"]);
  }, 20_000);

  it("sorts, hides and picks columns from its right click, with the menu open for the next, and keeps the choice", async () => {
    await open();
    right(head(/Drives$/)); press("Sort least first");
    expect(head(/Drives$/).getAttribute("aria-sort")).toBe("ascending");
    right(head(/Network$/)); press("Hide network");
    expect(screen.queryByRole("columnheader", { name: /Network$/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Choose columns" }));
    press("PID"); press("Publisher");
    expect(items().find((i) => i.textContent === "PID")!.getAttribute("aria-checked")).toBe("true");
    expect(within(key("handbrake.exe")).getByLabelText("PID 7412")).toBeTruthy();
    expect(within(key("handbrake.exe")).getByLabelText("Publisher HandBrake Team")).toBeTruthy();
    cleanup();
    await open();
    expect(head(/PID$/)).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: /Network$/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Choose columns" })); press("In groups");
    expect(screen.queryByRole("rowgroup", { name: "Background" })).toBeNull();
    press("Put the columns back");
    expect(head(/Network$/)).toBeTruthy();
  }, 20_000);
});

describe("a process", () => {
  it("has its details, and its own menu with End it and what it started", async () => {
    await open("Processes");
    expect(rows().length).toBeGreaterThan(30);
    expect(words(right(key("pid:5208")))).toEqual(["Switch to", "Close…", "Pause…", "Efficiency mode…", "Priority", "Processor cores", "Open file location", "Search online", "Properties", "Copy", "End…", "End it and what it started…"]);
    press("End it and what it started…");
    const c = await card("End Chrome");
    await waitFor(() => expect(c.textContent).toContain("Processes 8"));
    fireEvent.click(within(c).getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Ending one of them closes none of the app's windows, and the card doesn't say it does.
    right(key("pid:5240")); press("End…");
    const one = await card("End Chrome");
    await waitFor(() => expect(one.textContent).toContain("Processes 1"));
    expect(one.textContent).not.toContain("all its processes");
    expect(within(one).queryByRole("list", { name: "Open windows" })).toBeNull();
  }, 20_000);
});

describe("a service", () => {
  it("opens its details, and goes to its process from there", async () => {
    await open("Services");
    fireEvent.click(key("service:Spooler"));
    const d = await dialog("Print Spooler");
    expect(d.getByText(/^Holds print jobs/)).toBeTruthy();
    fireEvent.click(d.getByRole("button", { name: "PID 1140" }));
    const p = await dialog("Service Host");
    expect(await p.findByRole("button", { name: "Print Spooler" })).toBeTruthy();
  }, 20_000);

  it("starts, stops, restarts and sets how it starts, each on Rig's card, and Stop shows until undone", async () => {
    await open("Services");
    expect(words(right(key("service:Spooler")))).toEqual(["Stop…", "Restart…", "How it starts", "Go to its process", "Search online", "Copy"]);
    press("Stop…");
    const c = within(await card("Stop Print Spooler"));
    expect(c.getByText(/^Stops Print Spooler now/)).toBeTruthy();
    fireEvent.click(await c.findByRole("button", { name: "Show what runs" }));
    const go = await c.findByRole("button", { name: "Apply" }) as HTMLButtonElement;
    await waitFor(() => expect(go.disabled).toBe(false), { timeout: 4000 });
    fireEvent.click(go);
    await waitFor(() => expect(key("service:Spooler").textContent).toContain("Stopped"), { timeout: 4000 });
    fireEvent.click(await within(screen.getByRole("dialog")).findByRole("button", { name: /^Undo/ }));
    await waitFor(() => expect(key("service:Spooler").textContent).toContain("Running"), { timeout: 4000 });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(words(right(key("service:BITS")))[0]).toBe("Start…");
    // What Windows or its own setting won't have says so.
    expect(right(key("service:MapsBroker"))[0].textContent).toContain("It's turned off");
    expect(right(key("service:WinDefend"))[0].textContent).toContain("Windows doesn't let it be stopped");
    right(key("service:SysMain")); press("How it starts");
    await waitFor(() => expect(words(items())).toEqual(["Automatic…", "Automatic, delayed…", "When needed…", "Off…"]));
    press("Off…");
    await card("Make SysMain never start");
  }, 30_000);

  it("narrows to what runs and to what isn't Windows' own", async () => {
    await open("Services");
    const pick = (name: string) => { fireEvent.click(screen.getByRole("button", { name: "Which services" })); press(name); };
    const all = rows().length;
    pick("Running");
    expect(rows().length).toBeLessThan(all);
    pick("Leave out Windows' own");
    expect(rows()).toEqual(["service:NVDisplay.ContainerLocalSystem", "service:RigRecorder"]);
  }, 20_000);
});

describe("a startup app", () => {
  it("is a row with what it cost, in Rig's groups, and its details say what it is", async () => {
    await open("Startup");
    const off = within(screen.getByRole("rowgroup", { name: "Rig suggests turning off" }));
    expect(off.getAllByRole("switch")).toHaveLength(5);
    expect(within(key("startup:Steam")).getByLabelText("Impact High")).toBeTruthy();
    expect(within(key("startup:Steam")).getByLabelText("Processor time 2.1 s")).toBeTruthy();
    fireEvent.click(key("startup:Steam"));
    const d = await dialog("Steam");
    expect(d.getByText("Game store and launcher. Fine to turn off.")).toBeTruthy();
    fireEvent.click(d.getByRole("button", { name: "Yes" }));
    await screen.findByRole("region", { name: "4 processes" });
  }, 20_000);

  it("drafts with its switch and reviews on Rig's own sheet, or goes straight there from the menu", async () => {
    const client = await open("Startup"), preview = vi.spyOn(client, "preview");
    fireEvent.click(screen.getByRole("switch", { name: "Steam starts with Windows" }));
    fireEvent.click(screen.getByRole("switch", { name: "NVIDIA Broadcast starts with Windows" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Review 2 changes" }));
    const sheet = await dialog("Change 2 startup apps?");
    expect(preview.mock.lastCall![1] as Step[]).toEqual([{ kind: "fix", call: { kind: "startup.app", name: "Steam", enabled: false } }, { kind: "fix", call: { kind: "startup.app", name: "NVIDIA Broadcast", enabled: true } }]);
    fireEvent.click(sheet.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(words(right(key("startup:Discord")))).toEqual(["Turn off…", "See it running", "Open file location", "Search online", "Properties", "Copy"]);
    press("Turn off…");
    await waitFor(() => expect(preview.mock.lastCall![1]).toEqual([{ kind: "fix", call: { kind: "startup.app", name: "Discord", enabled: false } }]));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  }, 20_000);

  it("leaves a Store app's switch to Windows, and says so", async () => {
    await open("Startup");
    expect(within(key("startup:Phone Link")).queryByRole("switch")).toBeNull();
    expect(right(key("startup:Phone Link"))[0].textContent).toBe("Turn offWindows keeps a Store app's switch in Settings, under Apps, Startup");
  }, 20_000);

  it("is where the startup apps list points for what each costs", async () => {
    location.hash = "overview";
    render(<RigApp client={new DemoClient()} />);
    fireEvent.click(await screen.findByRole("button", { name: /^8 apps start with Windows/ }));
    fireEvent.click(await screen.findByRole("button", { name: "What each one costs" }));
    await screen.findByRole("treegrid", { name: "Startup apps" }, { timeout: 4000 });
  }, 20_000);
});

describe("before now", () => {
  it("shows what each app used over the stretch picked, sorted by any of it", async () => {
    await open();
    fireEvent.click(screen.getByRole("radio", { name: "Week" }));
    await screen.findByRole("treegrid", { name: "What apps used" }, { timeout: 4000 });
    expect(rows()[0]).toBe("past:handbrake.exe");
    fireEvent.click(within(head(/Downloaded$/)).getByRole("button"));
    expect(rows()[0]).toBe("past:steam.exe");
    fireEvent.click(key("past:chrome.exe"));
    // What it uses now is Now's.
    await dialog("Google Chrome");
    expect(screen.getByRole("radio", { name: "Live" }).getAttribute("aria-checked")).toBe("true");
  }, 20_000);
  it("says in a line that Windows keeps no such record here", async () => {
    const client = new DemoClient();
    client.appsUsed = async () => null;
    await open("Apps", client);
    fireEvent.click(screen.getByRole("radio", { name: "Day" }));
    expect(await screen.findByText("Windows keeps no record of what apps used on this PC.")).toBeTruthy();
  }, 20_000);
});

it("lists who is signed in only when more than one person is, and a press shows their processes", async () => {
  const client = new DemoClient();
  client.pcUsers = async () => [{ id: 1, name: "Demo", state: "Active", me: true, cpu: 20, memMb: 9000, processes: 180 }, { id: 2, name: "Guest", state: "Disconnected", processes: 30 }];
  await open("Apps");
  expect(screen.queryByRole("button", { name: "Users" })).toBeNull();
  cleanup();
  await open("Apps", client);
  fireEvent.click(await screen.findByRole("button", { name: "Users" }));
  fireEvent.click(key("user:1"));
  await screen.findByRole("treegrid", { name: "Processes" });
  expect(rows()).toContain("pid:5208");
  expect(rows()).not.toContain("pid:712");
}, 20_000);
