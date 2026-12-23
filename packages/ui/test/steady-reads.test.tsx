// What a page shows while it reads the PC, when a read fails, and when you come back to it. Each read is held or failed
// on purpose here, the way a slow or busy helper does on a real PC.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { RigClient } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

type Method = Exclude<{ [K in keyof RigClient]-?: NonNullable<RigClient[K]> extends (...a: never[]) => unknown ? K : never }[keyof RigClient], undefined>;

/** The demo PC with some reads held until they're let go, failing until told otherwise, and all of them counted. */
class Steered extends DemoClient {
  held = new Set<Method>();
  failing = new Set<Method>();
  calls: string[] = [];
  private waiting: (() => void)[] = [];
  constructor() {
    super();
    const steer = (name: Method) => {
      const real = ((this as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name]).bind(this);
      (this as unknown as Record<string, unknown>)[name] = async (...args: unknown[]) => {
        this.calls.push(name);
        if (this.held.has(name)) await new Promise<void>((go) => this.waiting.push(go));
        if (this.failing.has(name)) throw new Error("The helper didn't answer in time.");
        return real(...args);
      };
    };
    for (const m of ["devices", "screens", "drivers", "sleepWake", "securityCheckup", "appUpdates", "devSetup", "firmware", "bootDisk", "upgrades", "shop", "history", "events", "changes", "manuals", "gameReady", "inputSettings", "readSettings", "runningApps", "preview"] as Method[]) steer(m);
  }
  count = (m: Method) => this.calls.filter((c) => c === m).length;
  letGo() { this.held.clear(); const w = this.waiting; this.waiting = []; w.forEach((go) => go()); }
}

const go = async (hash: string) => { await act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); }); };
async function open(hash: string, steer: (c: Steered) => void = () => {}) {
  const client = new Steered();
  steer(client);
  location.hash = hash;
  render(<RigApp client={client} />);
  await screen.findByRole("main");
  return client;
}
const heading = (name: string | RegExp) => screen.findByRole("heading", { name }, { timeout: 4000 });
const main = () => document.getElementById("main")!.textContent!;

beforeEach(() => { localStorage.clear(); location.hash = ""; });
afterEach(cleanup);

describe("coming back to a page", () => {
  it("shows what it read before at once, all of it, and the new answer once it comes", async () => {
    const client = await open("devices");
    await heading("Drivers");
    await screen.findByText("Rig only uses drivers Windows already has. It never downloads one.");
    const before = main();
    await go("settings");
    for (const m of ["devices", "screens", "drivers"] as const) client.held.add(m);
    await go("devices");
    expect(screen.queryByText("Reading devices…")).toBeNull();
    expect(main()).toBe(before);
    expect(client.count("devices")).toBe(2);
    await act(async () => { client.letGo(); });
    expect(main()).toBe(before);
  }, 20_000);

  it("never shows one PC's answer for another", async () => {
    localStorage.setItem("rig.pc", "demo-atlas");
    const client = await open("sleep");
    await heading(/^Woke up \d+ times at night this week$/);
    client.held.add("sleepWake");
    await go("web");
    fireEvent.click(await screen.findByRole("button", { name: /Pebble/ }));
    await go("sleep");
    await screen.findByText("Reading what keeps it awake and what woke it…");
    expect(screen.queryByRole("heading", { name: /^Woke up/ })).toBeNull();
    await act(async () => { client.letGo(); });
    await heading("Sleeps when it should");
  }, 20_000);

  it("reads again after a change is undone in Rig, once", async () => {
    const client = await open("sleep");
    await heading(/^Woke up/);
    expect(client.count("sleepWake")).toBe(1);
    await go("changes");
    fireEvent.click((await screen.findAllByRole("button", { name: /^Undo:/ }))[0]);
    await screen.findByText(/^Undid/, {}, { timeout: 4000 });
    await go("sleep");
    await heading(/^Woke up/);
    expect(client.count("sleepWake")).toBe(2);
  }, 20_000);

  it("keeps the last answer when a later read fails, and says when it's from", async () => {
    const client = await open("sleep");
    await heading(/^Woke up/);
    await go("settings");
    client.failing.add("sleepWake");
    await go("sleep");
    expect(await screen.findByText(/^Rig couldn't read these again just now, so this is from \d{1,2}:\d\d.*\.$/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^Woke up/ })).toBeTruthy();
    client.failing.clear();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/again just now/)).toBeNull());
  }, 20_000);
});

describe("Try again", () => {
  it.each([
    ["safety", "securityCheckup", "Check for problems"],
    ["sleep", "sleepWake", "Rig couldn't read sleep and wake"],
    ["devices", "devices", "Rig couldn't read the devices"],
    ["devices", "drivers", "Drivers"],
    ["devices", "screens", "Screens"],
    ["games", "gameReady", "Rig couldn't read the settings games care about"],
    ["windows", "inputSettings", /^Keyboard and mouse/],
    ["apps", "devSetup", "Rig couldn't read WSL, features and your PATH"],
    ["manuals", "manuals", "Manuals"],
  ] as const)("on %s says it's trying, stays put and keeps the keyboard (%s)", async (page, read, title) => {
    const client = await open(page, (c) => c.failing.add(read));
    const section = (await heading(title)).closest("section") as HTMLElement;
    const again = await within(section).findByRole("button", { name: "Try again" });
    client.failing.clear();
    client.held.add(read);
    again.focus();
    fireEvent.click(again);
    await waitFor(() => expect(again.textContent).toBe("Trying again…"));
    expect(again.isConnected).toBe(true);
    expect(document.activeElement).toBe(again);
    // The failure stays said until there's an answer: nothing is claimed in between.
    fireEvent.click(again);
    const n = client.count(read);
    await act(async () => { client.letGo(); });
    await waitFor(() => expect(again.isConnected).toBe(false));
    expect(client.count(read)).toBe(n);
    // The answer took the button's place, so the keyboard goes to the section's heading, not to the top of the page.
    await waitFor(() => expect(document.activeElement?.tagName).toBe("H2"));
  }, 20_000);

  it("is offered when the parts that fit couldn't be read, and brings them", async () => {
    const client = await open("upgrades", (c) => c.failing.add("shop"));
    const again = await screen.findByRole("button", { name: "Try again" });
    expect(screen.getByText(/^Rig couldn't read the parts\./)).toBeTruthy();
    client.failing.clear();
    fireEvent.click(again);
    await screen.findByRole("navigation", { name: "Kinds of part" });
  }, 20_000);
});

describe("while a page reads, and after a read failed", () => {
  it("doesn't call an app check that failed fine, or leave it reading for ever", async () => {
    await open("apps", (c) => { c.failing.add("appUpdates"); c.failing.add("devSetup"); });
    const head = await heading("Rig couldn't read your apps and setup");
    expect(head.className).not.toContain("is-fine");
    expect(main()).not.toMatch(/Reading WSL|Not checked yet|Asking winget/);
    // The one failure is said once, with one way to try again.
    expect(screen.getAllByText("The helper didn't answer in time.")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);
  }, 20_000);

  it("says the BIOS settings couldn't be read, not that they need the app it's in", async () => {
    await open("pc/motherboard", (c) => c.failing.add("firmware"));
    fireEvent.click(await screen.findByRole("tab", { name: "BIOS" }));
    expect(await screen.findByText(/^Rig couldn't read Secure Boot, the security chip and virtualization\./)).toBeTruthy();
    expect(main()).not.toContain("in the Rig app on Atlas");
  }, 20_000);

  it("doesn't say there's nothing worth adding before it has looked, or when it couldn't", async () => {
    const client = await open("pc/ram", (c) => c.held.add("upgrades"));
    await heading("Upgrade");
    expect(main()).not.toContain("Nothing worth adding");
    client.failing.add("upgrades");
    await act(async () => { client.letGo(); });
    expect(await screen.findByText(/^Rig couldn't read upgrade ideas\./)).toBeTruthy();
    expect(main()).not.toContain("Nothing worth adding");
  }, 20_000);

  it("doesn't call Home's week one Rig is still learning when its history couldn't be read", async () => {
    await open("overview", (c) => c.failing.add("history"));
    expect((await screen.findAllByText(/^Rig couldn't read this week's history\./)).length).toBeGreaterThan(0);
    expect(main()).not.toContain("still learning");
  }, 20_000);

  it("doesn't say Rig hasn't looked for a manual when the list couldn't be read", async () => {
    await open("manuals", (c) => c.failing.add("manuals"));
    expect(await screen.findByText(/^Rig couldn't read the manuals\./)).toBeTruthy();
    expect(main()).not.toContain("hasn't looked for this one yet");
  }, 20_000);

  it("doesn't say nothing has changed before the changes are read, or when they couldn't be", async () => {
    const client = await open("changes", (c) => c.held.add("changes"));
    await heading("Changes");
    expect(main()).not.toContain("Nothing has changed");
    client.failing.add("changes");
    await act(async () => { client.letGo(); });
    expect(await screen.findByText(/^Rig couldn't read the changes\./)).toBeTruthy();
    expect(main()).not.toContain("Nothing has changed");
    await go("tune");
    expect(main()).not.toContain("Nothing kept yet");
    client.failing.clear();
    await go("changes");
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await heading("Recent changes");
  }, 20_000);

  it("isn't live while it can't read what's running", async () => {
    await open("running", (c) => c.failing.add("runningApps"));
    expect(await screen.findByText(/^Rig couldn't read what's running\./)).toBeTruthy();
    expect(screen.queryByText("Live, every 2 seconds")).toBeNull();
  }, 20_000);

  it("counts Check for problems in the Safety tab's title, and calls nothing fine before it has checked", async () => {
    const client = await open("safety", (c) => c.held.add("securityCheckup"));
    const title = () => document.getElementById("safety-h")!;
    await waitFor(() => expect(title().textContent).toBe("Nothing needs a look so far"));
    expect(title().className).not.toContain("is-fine");
    await act(async () => { client.letGo(); });
    const found = () => document.querySelectorAll('.ck-tile[data-tone="look"], .ck-tile[data-tone="bad"]').length;
    await waitFor(() => expect(found()).toBeGreaterThan(1));
    expect(title().textContent).toBe(`${found()} things need a look`);
    expect(title().className).toContain("is-look");
  }, 20_000);

  // A backup is the person's choice and isn't counted, so the title said "Nothing on this tab needs a look", in green, over "Your files are not backed up".
  it("doesn't call the Safety tab all clear over files with no backup", async () => {
    await open("safety", (c) => {
      const read = c.securityCheckup.bind(c);
      Object.assign(c, { securityCheckup: async (id: string) => { const v = await read(id); return { ...v, tiles: v.tiles.map((t) => ({ ...t, tone: "ok" as const })) }; } });
    });
    await waitFor(() => expect(main()).toContain("Your files are not backed up"));
    const title = document.getElementById("safety-h")!;
    await waitFor(() => expect(title.textContent).toBe("Nothing needs a look, but Rig sees no backup of your files"));
    expect(title.className).not.toContain("is-fine");
  }, 20_000);
});

describe("the first time a page opens", () => {
  it("holds back what's under a part still being read, so it isn't pushed down, but not for more than a few seconds", async () => {
    const client = await open("safety", (c) => c.held.add("securityCheckup"));
    await heading("Check for problems");
    expect(screen.queryByRole("heading", { name: "Windows Update" })).toBeNull();
    await screen.findByRole("heading", { name: "Windows Update" }, { timeout: 7000 });
    // Its tiles keep their place meanwhile, named, with nothing said of them yet.
    expect([...document.querySelectorAll(".ck-tile-value")].map((t) => t.textContent)).toEqual(Array(6).fill("…"));
    await act(async () => { client.letGo(); });
    await waitFor(() => expect(document.querySelector(".ck-verdict")).toBeTruthy());
  }, 20_000);
});

describe("a card opened in place", () => {
  it("sits under its device's row, turns the button into Close, and Escape closes it with the keyboard back on the button", async () => {
    await open("devices");
    const row = (await screen.findByText(/stopped after it reported a problem/)).closest("li") as HTMLElement;
    const button = within(row).getByRole("button", { name: "Restart it…" });
    button.focus();
    fireEvent.click(button);
    const card = await within(row).findByRole("region", { name: /^Restart / }, { timeout: 4000 });
    expect(button.textContent).toBe("Close");
    expect(document.activeElement).toBe(button);
    fireEvent.keyDown(button, { key: "Escape" });
    await waitFor(() => expect(card.isConnected).toBe(false));
    expect(button.textContent).toBe("Restart it…");
    expect(document.activeElement).toBe(button);
    // From inside the card too.
    fireEvent.click(button);
    await within(row).findByText("This can't be undone.", {}, { timeout: 4000 });
    const inside = within(row).getByRole("button", { name: "Not now" });
    inside.focus();
    fireEvent.keyDown(inside, { key: "Escape" });
    await waitFor(() => expect(inside.isConnected).toBe(false));
    expect(document.activeElement).toBe(button);
    // Pressing it again closes it as well.
    fireEvent.click(button);
    fireEvent.click(button);
    expect(within(row).queryByRole("region", { name: /^Restart / })).toBeNull();
  }, 20_000);

  it("closes a device's restart from where its menu was", async () => {
    await open("devices");
    await screen.findByText("Rig only uses drivers Windows already has. It never downloads one.");
    const more = document.querySelector<HTMLElement>(".devices-group .more-btn")!;
    const row = more.closest("li") as HTMLElement;
    fireEvent.click(more);
    fireEvent.click(within(row).getAllByRole("menuitem")[0]);
    const close = await within(row).findByRole("button", { name: "Close" });
    expect(document.activeElement).toBe(close);
    fireEvent.click(close);
    await waitFor(() => expect(row.contains(document.activeElement)).toBe(true));
    expect(within(row).getByRole("button", { name: /^More for / })).toBeTruthy();
  }, 20_000);

  it("says it's reading before the review sheet opens", async () => {
    const client = await open("devices");
    const use = await screen.findByRole("button", { name: "Review: LG 27GP850, 60 of 165 Hz" });
    client.held.add("preview");
    fireEvent.click(use);
    expect(use.textContent).toBe("Reading the setting…");
    await act(async () => { client.letGo(); });
    await screen.findByRole("dialog", {}, { timeout: 4000 });
    await waitFor(() => expect(use.textContent).toBe("Review"));
  }, 20_000);
});
