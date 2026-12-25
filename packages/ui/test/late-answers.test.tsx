// What a page says when the PC is slow to answer, never does, fails after it has answered before, or stops sending
// readings: nothing old is called live or fine, nothing waits for ever, and a tick the person took away stays away.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import { pausedLabel, type DupeRead, type PC, type RigClient } from "@rig/core";
import { openSheet } from "./storage-sheet";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { reason } = await import("../src/reads");
const { homeWith } = await import("./home");

type Method = Exclude<{ [K in keyof RigClient]-?: NonNullable<RigClient[K]> extends (...a: never[]) => unknown ? K : never }[keyof RigClient], undefined>;
type Loose = Record<string, (...a: unknown[]) => Promise<unknown>>;

/** The demo PC with some reads held, slow or failing on purpose. An answer is made when it's asked for, as a PC's is. */
class Steered extends DemoClient {
  held = new Set<Method>();
  failing = new Set<Method>();
  slow = new Map<Method, number>();
  error: Error = new Error("The helper didn't answer in time.");
  /** What the PC on screen says of itself, changed. */
  as: (pc: PC) => PC = (pc) => pc;
  private waiting: (() => void)[] = [];
  constructor() {
    super();
    for (const name of ["devices", "sleepWake", "securityCheckup", "appUpdates", "devSetup", "history", "events", "changes", "manuals", "upgrades", "runningApps", "duplicates"] as Method[]) {
      const real = (this as unknown as Loose)[name].bind(this);
      (this as unknown as Loose)[name] = async (...args) => {
        if (this.failing.has(name)) throw this.error;
        const answer = await real(...args);
        if (this.held.has(name)) await new Promise<void>((go) => this.waiting.push(go));
        if (this.slow.has(name)) await new Promise((go) => setTimeout(go, this.slow.get(name)));
        return answer;
      };
    }
  }
  override watch(id: string, cb: (pc: PC) => void) { return super.watch(id, (pc) => cb(this.as(pc))); }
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
const main = () => document.getElementById("main")!.textContent!.replace(/\s+/g, " ");
/** From here on the clock is the test's: `later` moves it. */
const holdClock = (now = Date.now()) => { vi.useRealTimers(); vi.useFakeTimers({ shouldAdvanceTime: true }); vi.setSystemTime(now); };
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const ago20 = () => new Date(Date.now() - 20 * 60_000).toISOString();
const MIN = 60_000;

let pace = 1;
beforeEach(() => { localStorage.clear(); location.hash = ""; window.scrollTo = () => {}; pace = DemoClient.pace; DemoClient.pace = 0; });
afterEach(() => { cleanup(); vi.useRealTimers(); DemoClient.pace = pace; });

describe("a read that never answers", () => {
  it("says so after a minute with a way to try again, and still shows the answer when it comes", async () => {
    holdClock();
    const client = await open("devices", (c) => c.held.add("devices"));
    await later(30_000);
    expect(screen.queryByRole("heading", { name: "Rig couldn't read the devices" })).toBeNull();
    await later(31_000);
    expect(screen.getByRole("heading", { name: "Rig couldn't read the devices" })).toBeTruthy();
    expect(screen.getByText("There's no answer yet, so the PC may be busy. It shows here once it comes.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    await act(async () => { client.letGo(); });
    await later(100);
    expect(screen.queryByRole("heading", { name: "Rig couldn't read the devices" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Screens" })).toBeTruthy();
  }, 40_000);

  it("lets Check again be pressed again, over the last answer", async () => {
    const client = await open("sleep");
    await screen.findByRole("heading", { name: /^Woke up/ });
    client.held.add("sleepWake");
    holdClock();
    const again = screen.getByRole("button", { name: "Check again" });
    fireEvent.click(again);
    expect(again.textContent).toBe("Checking…");
    await later(61_000);
    expect(again.textContent).toBe("Check again");
    expect(screen.getByText(/^Rig couldn't read these again just now, so this is from /)).toBeTruthy();
    client.letGo();
    fireEvent.click(again);
    await later(500);
    expect(screen.queryByText(/again just now/)).toBeNull();
  }, 40_000);

  it("shows a log that's read every half minute even when each answer takes longer than a minute", async () => {
    holdClock();
    await open("events", (c) => c.slow.set("events", 70_000));
    for (let i = 0; i < 6; i++) await later(30_000);
    expect(main()).not.toContain("Reading the logs…");
    expect(document.querySelectorAll(".ev-group li button").length).toBeGreaterThan(0);
  }, 40_000);
});

describe("a change Rig just made", () => {
  const use165 = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Review: LG 27GP850, 60 of 165 Hz" }, { timeout: 5000 }));
    const sheet = within(await screen.findByRole("dialog"));
    const apply = await sheet.findByRole("button", { name: /^Apply/ }) as HTMLButtonElement;
    await waitFor(() => expect(apply.disabled).toBe(false), { timeout: 4000 });
    fireEvent.click(apply);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: 6000 });
  };

  it("is read back even when the list of changes couldn't be read at the start", async () => {
    const client = await open("devices", (c) => c.failing.add("changes"));
    await screen.findByText("LG 27GP850, 60 of 165 Hz");
    client.failing.clear();
    await use165();
    await waitFor(() => expect(screen.queryByText("LG 27GP850, 60 of 165 Hz")).toBeNull(), { timeout: 4000 });
  }, 30_000);

  it("isn't hidden by a read that began before it, and before the list of changes was there", async () => {
    const client = await open("sleep", (c) => { c.held.add("sleepWake"); c.slow.set("changes", 300); });
    await screen.findByText("Rig is asking Windows what woke it and what keeps it awake.");
    await act(async () => { await new Promise((r) => setTimeout(r, 500)); });
    let reads = 0;
    const real = client.sleepWake!.bind(client);
    client.sleepWake = (id) => { reads++; return real(id); };
    await go("changes");
    fireEvent.click((await screen.findAllByRole("button", { name: /^Undo:/ }))[0]);
    await screen.findByText(/^Undid/, {}, { timeout: 4000 });
    await go("sleep");
    await act(async () => { client.letGo(); });
    await screen.findByRole("heading", { name: /^Woke up/ });
    // The one that began before the undo doesn't count: another was made after it.
    expect(reads).toBe(1);
  }, 30_000);
});

describe("Duplicates", () => {
  const box = () => within(screen.getByRole("group", { name: "Duplicates" }));
  const ticks = () => (box().getAllByRole("checkbox") as HTMLInputElement[]);
  /** Storage keeps them in the Find big files sheet, on a tab of their own. */
  const find = async () => {
    const files = await openSheet(/big files/, "Ways to make room");
    fireEvent.click(files.getByRole("tab", { name: "Duplicates" }));
    fireEvent.click(await files.findByRole("button", { name: "Find duplicates" }, { timeout: 4000 }));
  };
  it("never ticks a copy again that the person unticked, and says while it compares again", async () => {
    const client = await open("pc/ssd");
    await find();
    await screen.findByText(/in extra copies/);
    await go("settings");
    await go("pc/ssd");
    const real = client.duplicates!.bind(client);
    let answer = () => {};
    client.duplicates = async (id) => {
      const r = await real(id) as DupeRead;
      await new Promise<void>((g) => { answer = g; });
      // One more set since, so the answer isn't the one on screen.
      return { ...r, groups: [...r.groups, { ...r.groups[0], files: r.groups[0].files.map((f) => ({ ...f, path: f.path.replace(/\\([^\\]+)$/, "\\New\\$1") })) }] };
    };
    await find();
    expect(await box().findByText(/^Comparing your files again… this list is from /)).toBeTruthy();
    const no = ticks().find((t) => t.checked)!, name = no.getAttribute("aria-label")!;
    const before = ticks().length;
    fireEvent.click(no);
    await waitFor(() => expect(answer).not.toBe(undefined));
    await act(async () => { answer(); await new Promise((r) => setTimeout(r, 50)); });
    await waitFor(() => expect(ticks().length).toBeGreaterThan(before));
    expect(box().queryByText(/^Comparing/)).toBeNull();
    const yes = ticks().filter((t) => t.checked);
    expect(yes.map((t) => t.getAttribute("aria-label"))).not.toContain(name);
    expect(box().getByRole("button", { name: new RegExp(`^Send ${yes.length} copies to the Recycle Bin`) })).toBeTruthy();
    // Nor on coming back.
    await go("settings");
    client.duplicates = real;
    await go("pc/ssd");
    await find();
    await screen.findByText(/in extra copies/);
    expect(ticks().filter((t) => t.checked).map((t) => t.getAttribute("aria-label"))).not.toContain(name);
  }, 30_000);

  it("puts the open card away when a tick changes, so it never sends a copy that's unticked", async () => {
    await open("pc/ssd");
    await find();
    fireEvent.click(await screen.findByRole("button", { name: /copies to the Recycle Bin/ }));
    await box().findByRole("button", { name: "Close" });
    fireEvent.click(ticks().find((t) => t.checked)!);
    expect(box().queryByRole("button", { name: "Close" })).toBeNull();
    expect(box().getByRole("button", { name: /to the Recycle Bin/ })).toBeTruthy();
  }, 30_000);
});

describe("nothing old is called live or fine", () => {
  it("Right now stops saying Live while nothing answers", async () => {
    holdClock();
    const client = await open("running");
    await screen.findByText("Live, every 2 seconds");
    client.held.add("runningApps");
    await later(14_000);
    expect(screen.queryByText("Live, every 2 seconds")).toBeNull();
  }, 30_000);

  it("Events doesn't say Live over a log it couldn't read", async () => {
    const client = await open("events");
    await screen.findByText("Live");
    await go("settings");
    client.failing.add("events");
    await go("events");
    await screen.findByText(/^Rig couldn't read the event log again just now/);
    expect(screen.queryByText("Live")).toBeNull();
    cleanup();
    await open("events", (c) => c.failing.add("events"));
    await screen.findByText(/^Rig couldn't read the event log\./);
    expect(screen.queryByText("Live")).toBeNull();
  }, 30_000);

  it("Safety doesn't say all is done over a check that just failed", async () => {
    const client = await open("safety", (c) => {
      const real = c.securityCheckup!.bind(c);
      c.securityCheckup = async (id) => { const v = await real(id); return { ...v, autoruns: [], extensions: [] }; };
      c.as = (pc) => ({ ...pc, security: { ...pc.security!, updates: { lastInstalledAt: Date.now() - 864e5, restartPending: false }, backup: { oneDrive: ["Documents", "Pictures", "Desktop"], fileHistoryAt: Date.now() - 36e5, fileHistory: { state: "on", drive: "D:" } } } } as PC);
    });
    await screen.findByRole("heading", { name: "Nothing needs doing" });
    await go("settings");
    client.failing.add("securityCheckup");
    await go("safety");
    expect(await screen.findByRole("heading", { name: "Nothing needs doing in what Rig could read" })).toBeTruthy();
    expect(screen.getByText(/^Rig couldn't read what starts by itself, your browsers and Defender's history again just now/)).toBeTruthy();
  }, 30_000);

  it("Home says once that its week is from before, when it couldn't be read again", async () => {
    homeWith("temps", "week", "events", "manuals");
    const client = await open("overview");
    await screen.findByText("Temperatures this week");
    await screen.findByText("Windows events");
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    await go("settings");
    for (const m of ["history", "events", "manuals"] as const) client.failing.add(m);
    await go("overview");
    expect(await screen.findAllByText(/^Rig couldn't read this week's history again just now, so this is from /)).toHaveLength(1);
    expect(screen.getByText(/^Rig couldn't read the event log again just now/)).toBeTruthy();
    expect(screen.getByText(/^Rig couldn't read the manuals again just now/)).toBeTruthy();
  }, 30_000);

  it("the Sensors tab doesn't say it's still learning when the week couldn't be read", async () => {
    await open("pc/cpu", (c) => c.failing.add("history"));
    fireEvent.click(await screen.findByRole("tab", { name: "Sensors" }));
    expect(await screen.findByText(/^Rig couldn't read this week's history\./)).toBeTruthy();
    expect(main()).not.toContain("once it has a few hours of readings");
  }, 30_000);

  it("a failure line says the time it's from, with the day once that's over", async () => {
    holdClock(new Date().setHours(23, 50, 0, 0));
    const day = new Date().toLocaleDateString(undefined, { weekday: "short" });
    const client = await open("sleep");
    await screen.findByRole("heading", { name: /^Woke up/ });
    await go("settings");
    client.failing.add("sleepWake");
    await go("sleep");
    const said = () => screen.getByText(/again just now, so this is from/).textContent!;
    await screen.findByText(/again just now, so this is from/);
    expect(said()).toMatch(/from 11:5\d/);
    await later(15 * MIN);
    expect(said()).toMatch(new RegExp(`from ${day},? 11:5\\d`));
  }, 30_000);
});

describe("readings that stopped", () => {
  const hot = (warn: boolean) => (pc: PC): PC => ({ ...pc, pausedSince: ago20(), alerts: [], issues: [], parts: { ...pc.parts, gpu: { ...pc.parts!.gpu, temp: 93, limit: 90, limitGuess: undefined, warn } } });

  it("says which part was hot at the last one, on Home and My PC", async () => {
    await open("overview", (c) => { c.as = hot(false); });
    await waitFor(() => expect(document.querySelector(".f-verdict")!.textContent).toMatch(/^Readings paused since .*\. Graphics card was at 93°C at the last reading\.$/));
    await go("pc");
    await waitFor(() => expect(main()).toContain("Graphics card was at 93°C at the last reading, 3° over its 90°C limit."));
    expect(main()).not.toContain("Nothing was running hot");
  }, 30_000);

  it("Settings and Ctrl K don't call them now", async () => {
    await open("settings/units", (c) => { c.as = hot(false); });
    await waitFor(() => expect(main()).toMatch(/graphics card was at 93°C at the last reading/));
    expect(main()).not.toMatch(/°C right now/);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    fireEvent.change(await screen.findByPlaceholderText(/^Search, or say/), { target: { value: "graphics card" } });
    expect(await screen.findByText("Graphics card, 93°C at the last reading")).toBeTruthy();
  }, 30_000);

  it("a part of a PC that's off says its readings are the last ones, never now", async () => {
    await open("pc/cpu", (c) => { c.as = (pc) => ({ ...pc, online: false, lastSync: new Date(Date.now() - 3 * 36e5).toISOString() }); });
    await waitFor(() => expect(document.querySelector(".part-lede")!.textContent).toMatch(/^\d+°C at the last reading/));
    expect(document.querySelector(".part-status")!.textContent).toBe("Last seen 3 hours ago");
    expect(document.querySelector(".part-head")!.textContent + document.querySelector(".part-lede")!.textContent).not.toMatch(/\bnow\b/);
  }, 30_000);

  it("gives the date once the weekday alone could be last week's", () => {
    const now = new Date(2026, 11, 18, 12).getTime();
    const since = (days: number) => pausedLabel({ online: true, pausedSince: new Date(now - days * 864e5).toISOString() }, now)!;
    expect(since(1)).toMatch(/since Thu/);
    expect(since(8)).toMatch(/since Dec 10/);
  });
});

describe("why a read failed", () => {
  it("blames the internet only for a request that never got through", () => {
    for (const m of ["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."]) expect(reason(new TypeError(m))).toBe("Check your internet connection, then try again.");
    expect(reason(new TypeError("Cannot read properties of undefined (reading 'network')"))).toBe("Try again in a moment.");
  });

  it("says a hot graphics card's alert in the unit picked, on Events", async () => {
    localStorage.setItem("rig.tempUnit", "f");
    await open("events", (c) => { c.as = (pc) => ({ ...pc, alerts: [{ id: "x", kind: "gpu-usual", severity: "warn", part: "gpu", title: "Graphics card runs hotter than it used to", detail: "In Forza it's been at 76°C lately, up from its usual 70°C.", since: ago20() } as never] }); });
    expect(await screen.findByText(/it's been at 169°F lately, up from its usual 158°F/)).toBeTruthy();
  }, 30_000);
});
