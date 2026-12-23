// The Logs screen and the recording card in chat, on the demo PCs.
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { PC, RecordingInfo } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");
const { LineChart } = await import("../src/chart");
const { highlights } = await import("../src/pages/logs/summary");
const { cleanEvents, eventTitle } = await import("@rig/core");
const { kindWord } = await import("../src/pages/logs/words");
const { Lanes, AllSensors, shortName } = await import("../src/pages/logs/Lanes");

/** The one quiet recorder line at the foot of the sidebar. */
const line = () => within(screen.getByLabelText("Recorder"));
const findLine = async () => within(await screen.findByLabelText("Recorder"));
/** Starts a recording from Logs: Record, then how long. */
async function record(length = "30 minutes") {
  fireEvent.click(await screen.findByRole("button", { name: "Record" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: length }));
}

// jsdom has no PointerEvent; the strip's tip shows only for a mouse, so the test needs one that carries pointerType.
if (typeof window.PointerEvent === "undefined") {
  class PointerEvent extends MouseEvent {
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerType = init.pointerType ?? ""; }
  }
  (window as unknown as { PointerEvent: unknown }).PointerEvent = PointerEvent;
}

async function open(route: string) {
  await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); });
}

/** A chart in the Charts card, picked by its switch when the card has one. */
function chart(name: string, scope: HTMLElement = document.body) {
  const group = within(scope).queryByRole("group", { name: "Chart" });
  const pick = group && within(group).queryByRole("button", { name });
  if (pick && pick.getAttribute("aria-pressed") !== "true") fireEvent.click(pick);
  return within(scope).getByRole("img", { name });
}

/** Opens Readings on a day of the background log. */
async function openDay() {
  await open("logs");
  fireEvent.click(within(await screen.findByRole("group", { name: "How far back" })).getByRole("button", { name: "Day" }));
}

/** Opens the Show menu and picks a part, like "Graphics card", or a reading across every part, like "Temperatures". */
function show(name: string, side: "Parts" | "Readings" = "Parts", scope: HTMLElement = document.body) {
  fireEvent.click(within(scope).getByRole("button", { name: /^Show / }));
  const menu = within(scope).getByRole("dialog", { name: "Show" });
  fireEvent.click(within(menu).getByRole("tab", { name: side }));
  fireEvent.click(within(menu).getByRole("menuitemradio", { name: new RegExp(`^${name}`) }));
}

describe("Logs", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; });
  afterEach(() => cleanup());

  it("is in the sidebar, counts what went wrong and filters the events by a count", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    expect(screen.getByRole("link", { name: /Logs/ }).getAttribute("href")).toBe("#logs");
    await open("logs");
    const tabs = await screen.findByRole("navigation", { name: "Logs" });
    expect(within(tabs).getAllByRole("link").map((a) => a.textContent)).toEqual(["Readings", "Right now", "Events", "Recordings", "Games"]);
    fireEvent.click(within(tabs).getByRole("link", { name: "Events" }));
    await open("events");
    const counts = await screen.findByRole("group", { name: "Show only" });
    const count = (name: RegExp) => within(counts).getByRole("button", { name });
    expect(count(/Driver resets/).textContent).toBe("2Driver resetsLast yesterday");
    expect(count(/Unexpected shutdown/).textContent).toMatch(/^1Unexpected shutdown/);
    expect(count(/Discord crash/).textContent).toMatch(/^1Discord crash/);
    expect(count(/Minor/).textContent).toMatch(/^4Minor/);
    expect(screen.queryByText("Reading the logs…")).toBeNull();

    // Every event is listed straight away, one line each, the latest five days first.
    const list = screen.getByRole("region", { name: "Log" });
    expect(within(list).getAllByRole("button", { expanded: false })).toHaveLength(4);
    within(list).getByText("Discord.exe crashed");
    // A row's dot is its count's: red for the PC's own problems, grey for an app crashing. Every row used to be red,
    // so Discord crashing read as red in the log and grey in its count above.
    const red = (el: HTMLElement) => el.classList.contains("look") || el.classList.contains("mark-look");
    const row = (title: string) => within(list).getAllByText(title)[0].closest("li")!;
    expect(red(count(/Discord crash/))).toBe(false);
    expect(red(row("Discord.exe crashed"))).toBe(false);
    expect(red(count(/Driver resets/))).toBe(true);
    expect(red(row("The graphics driver stopped and recovered"))).toBe(true);

    fireEvent.click(count(/Driver resets/));
    expect(count(/Driver resets/).getAttribute("aria-pressed")).toBe("true");
    expect(within(list).getAllByRole("button", { expanded: false })).toHaveLength(2);
    expect(within(list).queryByText("Discord.exe crashed")).toBeNull();
    expect(screen.queryByRole("region", { name: "Graphics driver reset" })).toBeNull();

    fireEvent.click(count(/Minor/));
    expect(within(list).getAllByRole("button", { expanded: false })).toHaveLength(4);
    fireEvent.click(within(list).getByRole("button", { name: "Remove filter: Minor" }));
    expect(within(list).getAllByRole("button", { expanded: false })).toHaveLength(4);
    expect(count(/Minor/).getAttribute("aria-pressed")).toBe("false");
  });

  it("shows each event once, with the recording that caught it as a link in its row, and older days on request", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("events");
    const list = await screen.findByRole("region", { name: "Log" });
    await within(list).findAllByText("The graphics driver stopped and recovered");
    // No dot timeline: the counts filter, and the list says the rest.
    expect(screen.queryByRole("group", { name: "Last 30 days" })).toBeNull();
    expect(within(list).queryByRole("group", { name: "Show" })).toBeNull();
    // A closer look and a recording are links in the event's row, not rows of their own.
    expect(within(list).queryByText(/^Closer look/)).toBeNull();
    expect(within(list).queryByText(/^Recording, finished/)).toBeNull();
    const reset = within(list).getAllByRole("button", { name: "Recording: The graphics driver stopped and recovered" });
    expect(reset).toHaveLength(1);
    expect(within(list).getAllByText("Discord.exe crashed")).toHaveLength(1);
    // The latest five days with entries, then older ones on request.
    expect(within(list).getAllByRole("region")).toHaveLength(5);
    fireEvent.click(within(list).getByRole("button", { name: /^Show older/ }));
    expect(within(list).getAllByRole("region").length).toBeGreaterThan(5);
    expect(within(list).queryByRole("button", { name: /^Show older/ })).toBeNull();
    // The link opens the recording in place.
    fireEvent.click(reset[0]);
    await screen.findByRole("heading", { level: 1, name: "The graphics driver stopped and recovered" });
  });

  // Record moved with each view: into the views row, Readings' bar, beside Events' heading or Games' tools, filled on
  // Recordings. It now keeps one place and one look, at the end of the views row, on a phone too.
  it("keeps Record in one place in every view, at the end of the views row", async () => {
    const was = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: /max-width: 760px/.test(q), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    try {
      render(<RigApp client={new DemoClient()} />);
      await screen.findByText(/Things to look at/i);
      for (const view of ["logs", "events", "recorded", "games"]) {
        await open(view);
        const row = screen.getByRole("navigation", { name: "Logs" }).parentElement!;
        const record = within(row).getByRole("button", { name: "Record" });
        expect(screen.getAllByRole("button", { name: "Record" })).toEqual([record]);
        expect(record.className).not.toContain("primary");
      }
      // Games' own tools stay in the head under the views.
      expect(within(screen.getByRole("button", { name: "Can it run a game?" }).closest(".page-head")!).queryByRole("button", { name: "Record" })).toBeNull();
    } finally { window.matchMedia = was; }
  });

  it("says the event log couldn't be read, not that nothing happened, and tries again", async () => {
    const client = new DemoClient();
    const real = client.events.bind(client);
    let fail = true;
    client.events = async (...args) => { if (fail) throw new Error("offline"); return real(...args); };
    render(<RigApp client={client} />);
    await screen.findByText(/Things to look at/i);
    await open("events");
    const log = await screen.findByRole("region", { name: "Log" });
    const alert = await within(log).findByRole("alert");
    expect(alert.textContent).toMatch(/Rig couldn't read the event log\. Offline\./);
    expect(within(log).queryByText(/^Nothing logged/)).toBeNull();
    fail = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await within(log).findAllByText("Discord.exe crashed");
    expect(within(log).queryByRole("alert")).toBeNull();
  });

  it("says the week couldn't be read, not that nothing was logged, and tries again", async () => {
    const client = new DemoClient();
    const real = client.history.bind(client);
    let fail = true;
    client.history = async (...args) => { if (fail) throw new Error("offline"); return real(...args); };
    render(<RigApp client={client} />);
    await screen.findByText(/Things to look at/i);
    await open("logs");
    const readings = await screen.findByRole("region", { name: "Readings" });
    const alert = await within(readings).findByRole("alert");
    expect(alert.textContent).toMatch(/Rig couldn't read the week\. Offline\./);
    expect(within(readings).queryByText(/^Nothing logged/)).toBeNull();
    fail = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await within(readings).findByLabelText("This week against the week before");
    // The month is the same history, already read: when reading it again fails it stays, and says when that is from.
    fail = true;
    fireEvent.click(within(readings).getByRole("button", { name: "Month" }));
    expect(await within(readings).findByText(/^Rig couldn't read what was recorded again just now, so this is from \d{1,2}:\d\d.*\.$/)).toBeTruthy();
  });

  it("shows each event as a row with its time and kind, opens what Windows wrote under Details, and asks about it", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("events");
    const details = await screen.findByRole("button", { name: "Details: Discord.exe crashed", expanded: false });
    const row = details.closest("li")!;
    // The row says what it was; who logged it, and the second, wait under Details.
    const body = document.getElementById(details.getAttribute("aria-controls")!)!;
    expect(within(row).getAllByText("Crash").length).toBeGreaterThan(0);
    expect(row.textContent!.replace(body.textContent!, "")).not.toMatch(/logged by|\d+:\d+:\d+/i);
    expect(body.hidden).toBe(true);
    fireEvent.click(details);
    expect(details.getAttribute("aria-expanded")).toBe("true");
    expect(details.textContent).toBe("Hide");
    expect(body.hidden).toBe(false);
    within(body).getByText(/^Logged by Application Error at \d+:\d+:\d+ [AP]M as event 1000$/);
    within(body).getByText(/discord_voice\.node/);
    fireEvent.click(within(row).getByRole("button", { name: /^Ask/ }));
    await screen.findByRole("complementary", { name: "Ask" });
    await screen.findByText(/Windows logged "Discord\.exe crashed" on Atlas/);
    expect(location.hash).toBe("#events");
  });

  it("groups events by day, with how many on each", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("events");
    const list = await screen.findByRole("region", { name: "Log" });
    await within(list).findAllByText("The graphics driver stopped and recovered");
    const days = within(list).getAllByRole("region");
    expect(days.length).toBeGreaterThan(1);
    for (const d of days) {
      const n = within(d).getAllByRole("listitem").length;
      within(d).getByText(n === 1 ? "1 entry" : `${n} entries`);
    }
  });

  it("shows a finished recording as what it found, and opens it from the events it caught", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("recorded");
    const recs = await screen.findByRole("region", { name: "Recordings" });
    // Each row leads with what it found, then what it watched for, with Open at its end.
    const row = within(recs).getByRole("button", { name: /Watch temperatures, load and Windows events while you play/ });
    const item = row.closest("li")!;
    expect(item.querySelector(".row-title")!.textContent).toMatch(/^The graphics driver stopped and recovered/);
    expect(item.querySelector(".row-meta")!.textContent).toMatch(/^Watch temperatures/);
    fireEvent.click(row);
    await screen.findByText("Heat most likely set it off");
  });

  it("leads a recording that caught the black screen with its most likely cause, what it ruled out and what to do", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("recorded");
    fireEvent.click(await screen.findByRole("button", { name: /Watch temperatures, load and Windows events while you play/ }));
    await screen.findByRole("heading", { level: 1, name: "The black screen, caught" });
    const lead = await screen.findByRole("region", { name: "Heat most likely set it off" });
    expect(lead.textContent).toMatch(/The graphics card had been above your normal for Cyberpunk 2077 for \d+ minutes and was at \d+°C when the graphics driver reset\./);
    // The same reset a week before, which Rig didn't record.
    expect(lead.textContent).toMatch(/Windows logged the same reset on .+, when Rig wasn't recording\./);

    // The temperature against the game's usual range from its earlier sessions, with the stretch above it and the moment.
    const chart = screen.getByRole("region", { name: "The 45 minutes Rig recorded" });
    within(chart).getByText(/^Your normal in Cyberpunk 2077, \d+ to \d+°C$/);
    within(chart).getByText("Above your normal");
    const svg = within(chart).getByRole("img", { name: /^Graphics card temperature during the recording, with black screen at/ });
    expect(svg.textContent).toMatch(/Black screen/);
    expect(svg.textContent).toMatch(/Goes above your normal/);
    expect(svg.textContent).toMatch(/load fell to 4% for about \d+ seconds/);
    within(chart).getByText("Cyberpunk 2077");

    const ruled = screen.getByRole("region", { name: "What it ruled out" });
    expect(within(ruled).getAllByRole("listitem").map((li) => li.querySelector("b")!.textContent)).toEqual(
      ["Ruled out: Not the processor", "Ruled out: Not memory", "Ruled out: Not another app", "Ruled out: The power held"]);
    within(ruled).getByText(/^Only Cyberpunk 2077 was busy/);

    const todo = screen.getByRole("region", { name: "What to do" });
    within(todo).getByText("It ran above your normal here. Dust is the usual cause.");
    fireEvent.click(within(todo).getByRole("button", { name: "I cleaned it" }));
    await within(todo).findByText("You cleaned it today. Record a game to check.");
    fireEvent.click(within(todo).getByRole("button", { name: "Record" }));
    await within(todo).findByText("Recording now. It shows in Logs.");

    // The busiest apps and the Windows events stay one press away, and Ask reads the recording.
    expect(screen.queryByText("Cyberpunk2077.exe", { selector: "td" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Apps and Windows events" }));
    screen.getByText("Cyberpunk2077.exe", { selector: "td" });
    screen.getByText("Windows events during the recording");
    const page = location.hash;
    expect(page).toMatch(/^#recorded\/./);
    fireEvent.click(screen.getByRole("button", { name: "Ask about this" }));
    await screen.findByRole("complementary", { name: "Ask" });
    await screen.findByText(/Found it\. At/, undefined, { timeout: 8000 });
    expect(location.hash).toBe(page);
  }, 12000);

  it("shows the conversation that started the recording, and lets you start and stop one", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("chat");
    await screen.findByText(/My screen went black/);
    const card = screen.getByText("Recording finished").closest(".rec-card") as HTMLElement;
    // The heading already says it finished, so no "Finished" chip repeats it.
    expect(within(card).queryByText("Finished")).toBeNull();
    // No line restating that a recording only reads.
    expect(within(card).queryByText(/Changes nothing/)).toBeNull();
    // What it found is a status line with a red dot, as "Needs a look" is elsewhere, not a whole red sentence.
    expect(within(card).getByText(/to look at\.$/).classList.contains("is-look")).toBe(true);
    screen.getByRole("button", { name: "See what Rig found" });

    await open("recorded");
    await record();
    // While it runs, the sidebar says how long is left with Stop beside it, and Record's place says it's recording.
    await (await findLine()).findByText(/^\d+ min left$/);
    line().getByRole("img", { name: "Recording" });
    expect(screen.queryByRole("button", { name: "Record" })).toBeNull();
    within(screen.getByRole("navigation", { name: "Logs" }).parentElement!).getByRole("button", { name: /^Recording, \d+ min left$/ });
    fireEvent.click(line().getByRole("button", { name: "Stop" }));
    // Stopped by hand, so the line goes and Record is back.
    await waitFor(() => expect(screen.queryByLabelText("Recorder")).toBeNull());
    await screen.findByRole("button", { name: "Record" });

    // A recording that caught nothing keeps its plain page: what Rig found, and nothing made up about a cause.
    const nothing = (await screen.findAllByText(/Nothing was recorded/))[0].closest("li")!;
    fireEvent.click(within(nothing).getByRole("button", { name: /^Open: / }));
    await screen.findByText("What Rig found");
    expect(screen.queryByText(/most likely/i)).toBeNull();
    expect(screen.queryByRole("region", { name: "What it ruled out" })).toBeNull();
  }, 15000);

  it("says plainly when a PC has no events and no recordings", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("recorded");
    await screen.findByText(/No recordings yet/);
    // Nothing running: no line in the sidebar, just Record at the end of the views row.
    expect(screen.queryByLabelText("Recorder")).toBeNull();
    screen.getByRole("button", { name: "Record" });
    await open("events");
    await screen.findByText("Nothing logged on Pebble in the last 30 days.");
    expect(screen.queryByRole("group", { name: "Show only" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Last 30 days" })).toBeNull();
    // Nothing to narrow, so no "0 All, 0 Problems" filter either.
    expect(screen.queryByRole("group", { name: "Show" })).toBeNull();
  });

  it("shows a recording in °F when that's the unit picked", async () => {
    localStorage.setItem("rig.tempUnit", "f");
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("recorded");
    fireEvent.click(await screen.findByRole("button", { name: /Watch temperatures, load and Windows events while you play/ }));
    const found = await screen.findByText("Heat most likely set it off");
    const page = found.closest(".page")!;
    await waitFor(() => expect(page.textContent).toMatch(/\d+°F/));
    expect(page.textContent).not.toMatch(/°C/);
    expect(screen.getByRole("img", { name: /^Graphics card temperature during the recording/ }).textContent).toMatch(/\d+°F safe limit/);
    screen.getByText(/^Your normal in Cyberpunk 2077, \d+ to \d+°F$/);
  });

  it("finds the Logs screen and a recording from the search palette", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const search = await screen.findByRole("textbox", { name: "Search" });
    fireEvent.change(search, { target: { value: "crashes" } });
    screen.getByRole("button", { name: /^Events In Logs: everything that happened/ });
    fireEvent.change(search, { target: { value: "sensors" } });
    screen.getByRole("button", { name: /^Logs Every sensor, live or back to the last month/ });
    expect(screen.queryByRole("button", { name: /^Performance/ })).toBeNull();
    fireEvent.change(search, { target: { value: "while you play" } });
    fireEvent.click(await screen.findByRole("button", { name: /^Watch temperatures, load and Windows events while you play/ }));
    // A recording opened from anywhere has its own address under Recordings.
    await waitFor(() => expect(location.hash).toMatch(/^#recorded\/./));
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    await screen.findByText("Heat most likely set it off");
  });

  it("shows what's happening now: readings that move as they come in, and every log entry on Events", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    // Readings that came in on Home are already drawn when Logs opens; nobody waits for the chart to fill.
    await act(() => new Promise((r) => setTimeout(r, 4500)));
    await open("logs");
    expect(within(screen.getByRole("navigation", { name: "Logs" })).getByRole("link", { name: "Readings" }).getAttribute("aria-current")).toBe("page");
    const readings = screen.getByRole("region", { name: "Readings" });
    fireEvent.click(within(readings).getByRole("button", { name: "Now" }));
    const temps = await within(readings).findByRole("img", { name: "Temperatures" }, { timeout: 500 });
    within(readings).getByRole("heading", { name: "Last 5 minutes" });
    // What's on screen is not a recording, so it carries no record light.
    expect(within(readings).queryByText("Live")).toBeNull();
    within(readings).getByText(/^Live, a reading every 2 s$/);
    // Now, then the stretches back to the month.
    const spans = within(readings).getByRole("group", { name: "How far back" });
    expect(within(spans).getAllByRole("button").map((b) => b.textContent)).toEqual(["Now", "Hour", "Last night", "Day", "Week", "Month"]);
    const liveSwitch = within(spans).getByRole("button", { name: "Now" });
    expect(liveSwitch.getAttribute("aria-pressed")).toBe("true");
    // Rig has only been open a few seconds, so an hour of readings starts partway, and says when.
    fireEvent.click(within(spans).getByRole("button", { name: "Hour" }));
    expect(liveSwitch.getAttribute("aria-pressed")).toBe("false");
    within(readings).getByRole("heading", { name: "Last hour" });
    within(readings).getByText(/Readings start at .*, when Rig opened. For earlier ones, pick Day\./);
    fireEvent.click(liveSwitch);
    expect(liveSwitch.getAttribute("aria-pressed")).toBe("true");
    within(readings).getByRole("heading", { name: "Last 5 minutes" });
    // The line moves with each new reading. A new stretch draws a new chart, so it's the one on screen now.
    expect(temps.isConnected).toBe(false);
    const now = within(readings).getByRole("img", { name: "Temperatures" });
    const line = () => [...now.querySelectorAll("path")].map((p) => p.getAttribute("d")).join("|");
    const before = line();
    await waitFor(() => expect(line()).not.toBe(before), { timeout: 4000 });

    await open("events");
    const log = await screen.findByRole("region", { name: "Log" });
    (await within(log).findAllByText("The graphics driver stopped and recovered"));
  }, 15000);

  it("redraws today's readings when the background log gets a newer reading, even when its count stays the same", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0));
    try {
      const client = new DemoClient();
      const watch = client.watchRecordings.bind(client);
      let send!: (list: RecordingInfo[]) => void;
      let list: RecordingInfo[] = [];
      client.watchRecordings = (id, cb) => { send = cb; return watch(id, (l) => { list = l; cb(l); }); };
      const read = client.recording.bind(client);
      let reads = 0;
      // The first read of today is a reading short, the way it is just before its newest reading lands.
      client.recording = async (id, rid) => {
        const r = await read(id, rid);
        if (!r || !rid.startsWith("bg-d-")) return r;
        reads++;
        return reads === 1 ? { ...r, samples: r.samples.slice(0, -1) } : r;
      };
      render(<RigApp client={client} />);
      await screen.findByText(/Things to look at/i);
      await openDay();
      await screen.findByRole("heading", { name: "Today" });
      const readings = screen.getByRole("region", { name: "Readings" });
      const span = await within(readings).findByText(/ to .*, every 30 s$/);
      const before = span.textContent;
      // A day keeps a set number of readings, so the newest one replaces an old one: same count, later finish.
      const today = list.filter((r) => r.id.startsWith("bg-d-")).sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))[0];
      await act(async () => { send(list.map((r) => (r.id === today.id ? { ...r, finishedAt: (r.finishedAt ?? 0) + 30_000 } : r))); });
      await waitFor(() => expect(within(readings).getByText(/ to .*, every 30 s$/).textContent).not.toBe(before));
    } finally { vi.useRealTimers(); }
  });

  it("shows a day of the background log with every sensor, and opens its closer look from Events", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0));
    try {
      render(<RigApp client={new DemoClient()} />);
      await screen.findByText(/Things to look at/i);
      await openDay();
      await screen.findByRole("heading", { name: "Today" });
      expect(within(screen.getByRole("navigation", { name: "Logs" })).getByRole("link", { name: "Readings" }).getAttribute("aria-current")).toBe("page");
      fireEvent.click(screen.getByRole("button", { name: "Day before" }));
      await screen.findByRole("heading", { name: "Yesterday" });
      const readings = screen.getByRole("region", { name: "Readings" });
      await within(readings).findByRole("img", { name: "Temperatures" });
      chart("Fans", readings);
      show("Graphics card", "Parts", readings);
      within(readings).getByRole("rowheader", { name: "Hot spot" });
      chart("Power", readings);

      await open("events");
      const log = await screen.findByRole("region", { name: "Log" });
      // A closer look Rig took is named so on the link, the same as on its page.
      fireEvent.click((await within(log).findAllByRole("button", { name: "Closer look: The graphics driver stopped and recovered" }))[0]);
      await screen.findByRole("heading", { level: 1, name: "The graphics driver stopped and recovered" });
      // It answers first: whether heat had a part, from the hotter part against its limit.
      screen.getByText(/^Heat (doesn't look like the cause: the graphics card peaked at \d+°C, \d+° under its 90°C limit|may have played a part: the graphics card .+ 90°C limit)\.$/);
      const key = screen.getByLabelText("Key readings");
      within(key).getByText("Graphics card");
      within(key).getByText("limit 90°C");
      // Every sensor is there, folded under the finding and its chart.
      const all = screen.getByRole("region", { name: /^All sensors/ });
      expect(within(all).getByRole("button", { name: /^All sensors/ }).getAttribute("aria-expanded")).toBe("false");
      expect(key.compareDocumentPosition(all) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // A finished closer look doesn't say "Finished"; it ends on a question to ask, in words only.
      expect(screen.queryByText("Finished")).toBeNull();
      const page = location.hash;
      expect(page).toMatch(/^#events\/./);
      fireEvent.click(screen.getByRole("button", { name: "Ask about this" }));
      await screen.findByRole("complementary", { name: "Ask" });
      await screen.findByText(/"The graphics driver stopped and recovered" happened on .+, and Rig took a closer look\. Heat .+ What does it mean, and should I do anything\?/);
      expect(location.hash).toBe(page);
    } finally { vi.useRealTimers(); }
  });

  it("shows the day, the week or the month on the same chart, saying where the readings came from", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0));
    try {
      render(<RigApp client={new DemoClient()} />);
      await screen.findByText(/Things to look at/i);
      await open("logs");
      const readings = await screen.findByRole("region", { name: "Readings" });
      const spans = within(readings).getByRole("group", { name: "How far back" });
      // The week opens as its story; the switch shows every sensor instead, on the same chart as the other spans.
      expect(within(spans).getByRole("button", { name: "Week" }).getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(within(readings).getByRole("switch", { name: "All sensors" }));
      within(readings).getByRole("heading", { name: "Last 7 days" });
      expect(within(readings).queryByRole("button", { name: "Day before" })).toBeNull();
      await within(readings).findByRole("img", { name: "Temperatures" });
      expect(within(readings).queryByText("Every sensor, every 30 s")).toBeNull();

      fireEvent.click(within(spans).getByRole("button", { name: "Day" }));
      within(readings).getByRole("heading", { name: "Today" });
      await within(readings).findByRole("img", { name: "Temperatures" });

      // A month is longer than the background log keeps, so it's Rig's 10-minute history, on the same chart.
      fireEvent.click(within(spans).getByRole("button", { name: "Month" }));
      within(readings).getByRole("heading", { name: "Last 30 days" });
      within(readings).getByText("Every 10 minutes while Rig was open");
      const month = await within(readings).findByRole("img", { name: "Temperatures" });
      fireEvent.click(within(readings).getByRole("button", { name: "Show Whole PC" }));
      within(within(readings).getByRole("dialog", { name: "Show" })).getByRole("menuitemradio", { name: /^Processor/ });
      fireEvent.keyDown(document, { key: "Escape" });
      // A month's axis names a date every few days, not all thirty weekdays in a row.
      const dates = [...month.closest(".ln-lane")!.querySelector("svg.ln-axis")!.querySelectorAll("text.chart-tick")].map((t) => t.textContent ?? "").filter((x) => /^[A-Z][a-z]{2} \d+$/.test(x));
      expect(dates.length).toBeGreaterThan(1);
      expect(dates.length).toBeLessThan(15);
    } finally { vi.useRealTimers(); }
  });

  it("lists each chart's sensors under it, like a hardware monitor, picks a line out from its row, and finds any sensor", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 19, 9, 0));
    try {
      render(<RigApp client={new DemoClient()} />);
      await screen.findByText(/Things to look at/i);
      await openDay();
      await screen.findByRole("heading", { name: "Today" });
      const readings = screen.getByRole("region", { name: "Readings" });
      await within(readings).findByRole("img", { name: "Temperatures" });
      // One view: no separate table to switch to.
      expect(within(readings).queryByRole("button", { name: "Table" })).toBeNull();
      show("Graphics card", "Parts", readings);
      const temps = within(readings).getByRole("table", { name: "Temperatures, every sensor" });
      // Right under its chart.
      expect(within(readings).getByRole("img", { name: "Temperatures" }).closest<HTMLElement>(".ln-lane")!.contains(temps)).toBe(true);
      expect(within(temps).getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["Sensor", "Last", "Lowest", "Highest"]);
      const hot = within(temps).getByRole("row", { name: /^Hot spot/ });
      const [last, low, high] = within(hot).getAllByRole("cell").map((c) => c.textContent ?? "");
      for (const v of [last, low, high]) expect(v).toMatch(/^\d+°C$/);
      expect(parseInt(low)).toBeLessThanOrEqual(parseInt(last));
      expect(parseInt(high)).toBeGreaterThanOrEqual(parseInt(last));

      // Clicking a row picks its line out of the chart, and clicking again puts it back.
      const chart = within(readings).getByRole("img", { name: "Temperatures" });
      const lines = () => [...chart.querySelectorAll("path.ln-line")].map((l) => l.getAttribute("class") ?? "");
      expect(lines().some((c) => / (on|dim)$/.test(c))).toBe(false);
      const row = within(hot).getByRole("button", { name: "Hot spot" });
      fireEvent.click(row);
      expect(row.getAttribute("aria-pressed")).toBe("true");
      expect(lines().filter((c) => c.endsWith(" on"))).toHaveLength(1);
      expect(lines().filter((c) => c.endsWith(" dim")).length).toBe(lines().length - 1);
      fireEvent.click(row);
      expect(lines().some((c) => / (on|dim)$/.test(c))).toBe(false);

      // A search finds a sensor on any part, with its own chart and row.
      const find = within(readings).getByRole("combobox", { name: "Find a sensor" });
      fireEvent.change(find, { target: { value: "hot spot" } });
      const found = within(readings).getByRole("table", { name: "Graphics card, temperatures, every sensor" });
      expect(within(found).getAllByRole("rowheader").map((r) => r.textContent)).toEqual(["Hot spot"]);
      within(readings).getByRole("img", { name: "Graphics card, temperatures" });
      within(readings).getByText(/^1 of \d+$/);
      fireEvent.change(find, { target: { value: "nothing like this" } });
      within(readings).getByText(/No sensor matches/);
      show("Whole PC", "Parts", readings);
      expect((find as HTMLInputElement).value).toBe("");
      await within(readings).findByRole("table", { name: "Temperatures, every sensor" });
    } finally { vi.useRealTimers(); }
  });

  it("draws a day from Rig's history on a PC without the background log, and says how to get more", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("logs");
    const readings = await screen.findByRole("region", { name: "Readings" });
    fireEvent.click(within(readings).getByRole("button", { name: "Day" }));
    within(readings).getByRole("heading", { name: "Last 24 hours" });
    within(readings).getByText("Every 10 minutes while Rig was open");
    await within(readings).findByRole("img", { name: "Temperatures" });
    within(readings).getByText(/Turn on the background log in Settings on this laptop/);
  });

  it("opens a custom log with its highest readings and a chart of them", async () => {
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("recorded");
    const custom = await screen.findByRole("region", { name: "Custom logs" });
    fireEvent.click(within(custom).getByRole("button", { name: /Discord's memory/ }));
    await screen.findByRole("heading", { level: 1, name: /Discord's memory and processor use/ });
    const key = screen.getByLabelText("Key readings");
    within(key).getByText("Memory, highest");
    // Logging is the good state, so it has the green dot "Finished" has, not the grey of a log that's waiting.
    expect(screen.getByText("Logging").className).toContain("ok");
    screen.getByRole("img", { name: "Memory" });
    // The newest ten entries, then more a hundred at a time in the page, with no box that scrolls on its own.
    const rows = screen.getByText("Latest entries").closest("section")!;
    const entries = () => [...rows.querySelectorAll("tbody tr")].filter((tr) => tr.querySelector("td"));
    expect(entries()).toHaveLength(10);
    fireEvent.click(within(rows).getByRole("button", { name: "Show 100 more" }));
    expect(entries()).toHaveLength(110);
    expect(rows.querySelector(".custom-scroll")).toBeNull();
    // Its table says what each column is in the chart's own words and units, not the names the log wrote.
    expect([...rows.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(["Time", "Running", "Processes", "Processor", "Memory"]);
    // Each day is named once over its entries, so an entry's time is only a time and fits a phone on one line.
    expect(rows.querySelector("tbody tr")!.textContent).toMatch(/^[A-Z][a-z]{2} \d{1,2}$/);
    const first = [...entries()[0].querySelectorAll("td")].map((td) => td.textContent);
    expect(first[0]).toMatch(/^\d{1,2}:\d{2}:\d{2} [AP]M$/);
    expect(first[1]).toMatch(/^(Yes|No)$/);
    expect(first[2]).toMatch(/^\d+$/);
    expect(first[3]).toMatch(/^\d+%$/);
    expect(first[4]).toMatch(/^\d+(\.\d)? (GB|MB)$/);
  });

  it("fits a chart to its readings, so a few degrees of change fill it", () => {
    const t0 = Date.now() - 60_000;
    const points = Array.from({ length: 30 }, (_, k) => ({ t: t0 + k * 2000, v: [61 + (k % 4), 20 + (k % 3) * 2] }));
    const lanes = [
      { title: "Temperatures", type: "temperature" as const, limit: 95, series: [{ i: 0, cls: "c-ink", name: "Processor" }] },
      { title: "Usage", type: "load" as const, series: [{ i: 1, cls: "c-ink", name: "Processor" }] },
    ];
    render(<Lanes points={points} lanes={lanes} t0={t0} t1={t0 + 60_000} cursor={null} onCursor={() => {}} />);
    const ticks = (name: string) => [...screen.getByRole("img", { name }).querySelectorAll("text.chart-tick")].map((t) => Number.parseFloat(t.textContent ?? ""));
    const temps = ticks("Temperatures");
    // Readings from 61° to 64° get an axis a few degrees wide, not one from 60° up past the 95° limit.
    expect(Math.min(...temps)).toBeGreaterThanOrEqual(55);
    expect(Math.max(...temps)).toBeLessThanOrEqual(70);
    const usage = ticks("Usage");
    expect(Math.min(...usage)).toBeGreaterThan(0);
    expect(Math.max(...usage)).toBeLessThanOrEqual(40);
    // The limit is left off when the readings are far below it, and drawn when they come near.
    expect(screen.getByRole("img", { name: "Temperatures" }).querySelector(".chart-limit")).toBeNull();
    cleanup();
    const hot = points.map((p) => ({ ...p, v: [p.v[0]! + 26, p.v[1]] }));
    render(<Lanes points={hot} lanes={lanes} t0={t0} t1={t0 + 60_000} cursor={null} onCursor={() => {}} />);
    expect(screen.getByRole("img", { name: "Temperatures" }).querySelector(".chart-limit")).not.toBeNull();
  });

  it("draws a live line all the way to the right edge, so no gap opens before the next reading", () => {
    const now = Date.now();
    // A reading every 2 s, the newest one a moment ago, as the live view gets them.
    const points = Array.from({ length: 40 }, (_, k) => ({ t: now - 300 - (39 - k) * 2000, v: [50 + (k % 5)] }));
    const lanes = [{ title: "Temperatures", type: "temperature" as const, series: [{ i: 0, cls: "c-ink", name: "Processor" }] }];
    render(<Lanes points={points} lanes={lanes} t0={now - 60_000} t1={now} cursor={null} onCursor={() => {}} live />);
    const d = screen.getByRole("img", { name: "Temperatures" }).querySelector("path.ln-line")!.getAttribute("d") ?? "";
    const xs = [...d.matchAll(/[ML](-?[\d.]+),/g)].map((m) => Number(m[1]));
    // The chart is 900 wide with 8 to spare on the right, so the line has to reach 892.
    expect(Math.max(...xs)).toBeGreaterThanOrEqual(892);
  });

  it("draws a part's key lines, a highest and average where nothing sums its sensors up, and the rest on request", () => {
    const t0 = Date.now() - 60_000;
    const cpu = (type: "temperature" | "clock", name: string) => ({ id: `${type}-${name}`, hw: "cpu" as const, hwName: "", type, name, part: "cpu" });
    const sensors = [cpu("temperature", "CPU Package"), cpu("temperature", "Core Max"),
      ...[1, 2, 3, 4, 5, 6].map((n) => cpu("temperature", `P-Core #${n}`)), ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => cpu("clock", `P-Core #${n}`))];
    const points = Array.from({ length: 30 }, (_, k) => ({ t: t0 + k * 2000, v: sensors.map((s, i) => (s.type === "clock" ? (k + i) % 2 ? 800 : 5300 : 50 + ((k + i) % 6))) }));
    const r = { sensors, points, full: true, parts: [{ id: "cpu", name: "Processor", sensors: sensors.map((_, i) => i), lead: 0 }] };
    render(<AllSensors r={r} from={t0} to={t0 + 60_000} limits={{}} />);
    show("Processor");
    const lines = (name: string) => chart(name).querySelectorAll("path.ln-line").length;
    const names = (lane: HTMLElement) => within(lane).getAllByRole("rowheader").map((r) => r.textContent);
    // One chart at a time, the part's kinds of reading on a switch over it.
    expect(within(screen.getByRole("group", { name: "Chart" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Temperatures", "Speeds"]);
    // Temperatures: the package and the hottest core, not all eight.
    expect(lines("Temperatures")).toBe(2);
    const temps = chart("Temperatures").closest<HTMLElement>(".ln-lane")!;
    expect(names(temps)).toEqual(["Package", "Core max", "P-cores 6"]);
    // Speeds has no line that sums up its cores, so it draws their highest and average.
    expect(lines("Speeds")).toBe(2);
    expect(screen.queryByRole("img", { name: "Temperatures" })).toBeNull();
    const speeds = chart("Speeds").closest<HTMLElement>(".ln-lane")!;
    // Each line is a row under the chart, and the eight cores are one row that opens.
    expect(names(speeds)).toEqual(["Highest", "Average", "P-cores 8"]);
    const cores = within(speeds).getByRole("button", { name: "P-cores 8" });
    fireEvent.click(cores);
    expect(cores.getAttribute("aria-expanded")).toBe("true");
    expect(names(speeds)).toEqual(["Highest", "Average", "P-cores 8", ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `P-core ${n}`)]);
    expect(lines("Speeds")).toBe(10);
    fireEvent.click(cores);
    expect(names(speeds)).toHaveLength(3);
    expect(lines("Speeds")).toBe(2);
  });

  it("names a part's sensors without repeating the part, in plain words", () => {
    expect(shortName("CPU Core #3 Thread #2", "cpu")).toBe("Core 3, thread 2");
    expect(shortName("CPU Package", "cpu")).toBe("Package");
    expect(shortName("P-Core #1", "cpu")).toBe("P-core 1");
    expect(shortName("Core (Tctl/Tdie)", "cpu")).toBe("Core (Tctl/Tdie)");
    expect(shortName("GPU Hot Spot", "gpu")).toBe("Hot spot");
    expect(shortName("GPU Fan 1", "gpu")).toBe("Fan 1");
    expect(shortName("CPU", "motherboard")).toBe("CPU");
  });

  it("leaves out a sensor with no readings, and groups threads as one row", () => {
    const t0 = Date.now() - 60_000;
    const cpu = (name: string) => ({ id: name, hw: "cpu" as const, hwName: "", type: "load" as const, name, part: "cpu" });
    const sensors = [cpu("CPU Total"), cpu("CPU Core Max"), ...[1, 2].flatMap((c) => [1, 2].map((t) => cpu(`CPU Core #${c} Thread #${t}`))), cpu("CPU Memory")];
    const points = Array.from({ length: 10 }, (_, k) => ({ t: t0 + k * 2000, v: sensors.map((s) => (s.name === "CPU Memory" ? null : 10 + k)) }));
    const r = { sensors, points, full: true, parts: [{ id: "cpu", name: "Processor", sensors: sensors.map((_, i) => i), lead: 0 }] };
    render(<AllSensors r={r} from={t0} to={t0 + 60_000} limits={{}} />);
    show("Processor");
    const usage = screen.getByRole("img", { name: "Usage" }).closest<HTMLElement>(".ln-lane")!;
    expect(within(usage).getAllByRole("rowheader").map((x) => x.textContent)).toEqual(["Total", "Core max", "Threads 4"]);
  });

  it("shows a laptop's graphics chip asleep now, not its last reading from before it slept", () => {
    const t0 = Date.now() - 24 * 36e5;
    const s = (hw: "cpu" | "gpu", part: string, name: string) => ({ id: `${part}-${name}`, hw, hwName: "", type: "temperature" as const, name, part });
    const sensors = [s("cpu", "cpu", "CPU Package"), s("gpu", "gpu", "GPU Core")];
    // The chip ran an evening game at up to 71°C, then switched off: no graphics readings after that.
    const points = Array.from({ length: 144 }, (_, k) => ({ t: t0 + k * 600_000, v: [50 + (k % 5), k < 100 ? 63 + (k % 9) : null] }));
    const r = { sensors, points, full: true, parts: [{ id: "cpu", name: "Processor", sensors: [0], lead: 0 }, { id: "gpu", name: "Graphics card", sensors: [1], lead: 1 }] };
    const { rerender } = render(<AllSensors r={r} from={t0} to={Date.now()} limits={{ cpu: 95, gpu: 87 }} device={{ laptop: true, asleep: ["gpu"] }} />);
    const gpu = () => within(within(screen.getByRole("region", { name: "Parts" })).getAllByRole("button")[1]);
    expect(gpu().getByText("–")).toBeTruthy();
    expect(gpu().getByText("Asleep to save power")).toBeTruthy();
    expect(gpu().getByText(/^Highest 71°C at /)).toBeTruthy();
    expect(gpu().queryByText(/^6\d°C$/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show Whole laptop" }));
    expect(within(screen.getByRole("dialog", { name: "Show" })).getAllByRole("menuitemradio").map((o) => o.textContent)).toEqual(["Whole laptop", "Processor53°C", "Graphics cardAsleep"]);
    // Awake, or on a day gone by, it shows its last reading as before.
    rerender(<AllSensors r={r} from={t0} to={Date.now()} limits={{ cpu: 95, gpu: 87 }} device={{ laptop: true }} />);
    expect(gpu().queryByText("Asleep to save power")).toBeNull();
  });

  it("reads a laptop processor held at its limit under load as built, as Home does, not as slowing down", () => {
    const t0 = Date.now() - 60_000;
    const s = (type: "temperature" | "load", name: string) => ({ id: `cpu-${name}`, hw: "cpu" as const, hwName: "", type, name, part: "cpu" });
    const sensors = [s("temperature", "CPU Package"), s("load", "CPU Total")];
    // Working hard, at its 95°C limit the whole time.
    const points = Array.from({ length: 30 }, (_, k) => ({ t: t0 + k * 2000, v: [95, 70] }));
    const r = { sensors, points, full: true, parts: [{ id: "cpu", name: "Processor", sensors: [0, 1], lead: 0 }] };
    const row = () => within(within(screen.getByRole("region", { name: "Parts" })).getAllByRole("button")[0]);
    const { rerender } = render(<AllSensors r={r} from={t0} to={Date.now()} limits={{ cpu: 95 }} device={{ laptop: true, cpu: { name: "AMD Ryzen 9 8945HS", kind: "laptop" } }} />);
    expect(row().getByText("At its limit, as built")).toBeTruthy();
    expect(row().queryByText("Slowing itself down")).toBeNull();
    expect(row().getByText(/^Highest 95°C at /).classList.contains("look")).toBe(false);
    // A desktop chip that isn't built to sit at its limit is still slowing down, in rust.
    rerender(<AllSensors r={r} from={t0} to={Date.now()} limits={{ cpu: 95 }} device={{ laptop: false, cpu: { name: "AMD Ryzen 7 7800X3D", kind: "tower" } }} />);
    expect(row().getByText("Slowing itself down")).toBeTruthy();
    expect(row().getByText(/^Highest 95°C at /).classList.contains("look")).toBe(true);
    // And so is a laptop's, once Things to look at says its heat needs a look.
    rerender(<AllSensors r={r} from={t0} to={Date.now()} limits={{ cpu: 95 }} device={{ laptop: true, cpu: { name: "AMD Ryzen 9 8945HS", kind: "laptop", hot: true } }} />);
    expect(row().getByText("Slowing itself down")).toBeTruthy();
  });

  it("tells the part rows the graphics chip is asleep over a stretch up to now", async () => {
    /** Comet with its graphics chip switched off to save power. */
    class Asleep extends DemoClient {
      override watch(id: string, cb: (pc: PC) => void) {
        return super.watch(id, (pc) => cb({ ...pc, parts: { ...pc.parts, gpu: { ...pc.parts!.gpu, temp: undefined, asleep: true } } }));
      }
    }
    localStorage.setItem("rig.pc", "demo-comet");
    try {
      render(<RigApp client={new Asleep()} />);
      await screen.findByText(/Things to look at/i);
      await open("logs");
      const readings = await screen.findByRole("region", { name: "Readings" });
      fireEvent.click(within(within(readings).getByRole("group", { name: "How far back" })).getByRole("button", { name: "Day" }));
      const parts = await within(readings).findByRole("region", { name: "Parts" });
      const gpu = within(within(parts).getAllByRole("button").find((b) => b.textContent?.startsWith("Graphics"))!);
      expect(gpu.getByText("Asleep to save power")).toBeTruthy();
      expect(gpu.getByText("–")).toBeTruthy();
    } finally { localStorage.clear(); }
  });

  /** Where a chart draws each point of its first line on screen, after the move it makes between readings. */
  function onScreen(name: string) {
    const g = screen.getByRole("img", { name }).querySelector<SVGGElement>("g.ln-move")!;
    const tr = g.getAttribute("transform") ?? "";
    const m = tr.match(/matrix\(([^)]*)\)/)?.[1].split(",").map(Number);
    const slide = Number(tr.match(/translate\(([-\d.]+)/)?.[1] ?? 0);
    const [a, c, e, f] = m ? [m[0], m[3], m[4], m[5]] : [1, 1, slide, 0];
    const d = g.querySelector("path.ln-line")!.getAttribute("d") ?? "";
    return [...d.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].map((p) => [a * Number(p[1]) + e, c * Number(p[2]) + f]);
  }

  it("moves a live chart that's still filling in smoothly, with no jump when a reading comes in", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      // Rig opened a minute ago: the chart starts at the first reading and fills in toward now, a reading every 2 s.
      const opened = Date.now() - 60_000;
      const at = (n: number) => Array.from({ length: n }, (_, k) => ({ t: opened + k * 2000, v: [50 + Math.sin(k / 3) * 4] }));
      const lanes = [{ title: "Temperatures", type: "temperature" as const, series: [{ i: 0, cls: "c-ink", name: "Processor" }] }];
      const chart = (n: number) => <Lanes points={at(n)} lanes={lanes} t0={opened} t1={Date.now()} cursor={null} onCursor={() => {}} live liveSpan={5 * 60_000} rows={[{ last: 50, min: 46, max: 54 }]} />;
      vi.setSystemTime(opened + 30 * 2000 + 100);
      const { rerender } = render(chart(31));
      // A moment before the next reading, then as it comes in.
      vi.setSystemTime(Date.now() + 1890);
      rerender(chart(31));
      const before = onScreen("Temperatures");
      vi.setSystemTime(Date.now() + 20);
      rerender(chart(32));
      const after = onScreen("Temperatures");
      // Every point already drawn stays where it was, to within a pixel, rather than jumping to a new place.
      for (const [k, [x, y]] of before.entries()) {
        expect(Math.abs(after[k][0] - x)).toBeLessThan(1);
        expect(Math.abs(after[k][1] - y)).toBeLessThan(1);
      }
    } finally { vi.useRealTimers(); }
  });

  it("goes from filling in to sliding without a jump, once the readings reach back five minutes", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const T = Date.now();
      // Rig opened just under five minutes ago, so a few seconds on the readings fill the chart and it starts to slide.
      const opened = T - 5 * 60_000 + 3000;
      const upTo = (now: number) => Array.from({ length: Math.floor((now - opened) / 2000) + 1 }, (_, k) => ({ t: opened + k * 2000, v: [50 + Math.sin(k / 5) * 4] }));
      const lanes = [{ title: "Temperatures", type: "temperature" as const, series: [{ i: 0, cls: "c-ink", name: "Processor" }] }];
      const chart = (now: number) => {
        const pts = upTo(now);
        return <Lanes points={pts} lanes={lanes} t0={now - 5 * 60_000} t1={pts[pts.length - 1].t + 50} cursor={null} onCursor={() => {}} live liveSpan={5 * 60_000} rows={[{ last: 50, min: 46, max: 54 }]} />;
      };
      vi.setSystemTime(T + 50);
      const { rerender } = render(chart(T));
      let before = onScreen("Temperatures");
      // Every tenth of a second for twelve seconds, each point moves less than a pixel.
      for (let k = 1; k <= 120; k++) {
        vi.setSystemTime(T + 50 + k * 100);
        rerender(chart(T + k * 100));
        const after = onScreen("Temperatures");
        for (const [j, [x, y]] of before.entries()) {
          expect(Math.abs(after[j][0] - x)).toBeLessThan(1);
          expect(Math.abs(after[j][1] - y)).toBeLessThan(1);
        }
        before = after;
      }
    } finally { vi.useRealTimers(); }
  });

  it("slides a live chart without reshaping its line as readings come in", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const start = Date.now();
      // Readings that flip up and down every 2 s, as a sensor's do.
      const at = (n: number) => Array.from({ length: n }, (_, k) => ({ t: start + k * 2000, v: [50 + (k % 2 ? 3 : -3) + (k % 7)] }));
      const lanes = [{ title: "Temperatures", type: "temperature" as const, series: [{ i: 0, cls: "c-ink", name: "Processor" }] }];
      const chart = (n: number) => <Lanes points={at(n)} lanes={lanes} t0={Date.now() - 5 * 60_000} t1={Date.now()} cursor={null} onCursor={() => {}} live liveSpan={5 * 60_000} rows={[{ last: 50, min: 47, max: 59 }]} />;
      vi.setSystemTime(start + 200 * 2000 + 50);
      const { rerender } = render(chart(201));
      vi.setSystemTime(Date.now() + 1900);
      rerender(chart(201));
      const before = onScreen("Temperatures");
      vi.setSystemTime(Date.now() + 50);
      rerender(chart(202));
      const after = onScreen("Temperatures");
      // Each point on screen before the reading is still there after it, at the same place.
      const seen = before.filter(([x]) => x >= 42 && x <= 880);
      expect(seen.length).toBeGreaterThan(50);
      for (const [x, y] of seen) expect(after.some(([ax, ay]) => Math.abs(ax - x) < 1 && Math.abs(ay - y) < 1)).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it("shows the time and each line's reading beside the pointer", () => {
    const t0 = Date.now() - 60_000;
    const points = Array.from({ length: 30 }, (_, k) => ({ t: t0 + k * 2000, v: [50 + (k % 4), 60] }));
    const lanes = [{ title: "Temperatures", type: "temperature" as const, series: [{ i: 0, cls: "c-ink", name: "Processor" }, { i: 1, cls: "c-brass", name: "Graphics card" }] }];
    function Chart() {
      const [cursor, setCursor] = React.useState<number | null>(null);
      return <Lanes points={points} lanes={lanes} t0={t0} t1={t0 + 58_000} cursor={cursor} onCursor={setCursor} />;
    }
    render(<Chart />);
    expect(screen.queryByRole("status")).toBeNull();
    const chart = screen.getByRole("img", { name: "Temperatures" });
    // The pointer near the top of the chart, by the graphics card's line.
    fireEvent.pointerMove(chart, { clientX: 42 + 425, clientY: 8 });
    const tip = document.querySelector(".tip")!;
    expect(tip.getAttribute("role")).toBe("status");
    expect(tip.textContent).toMatch(/^\d+:\d\d:\d\d [AP]MProcessor5\d°CGraphics card60°C$/);
    // One dot, on the line nearest the pointer, which the readout picks out, and a line down through it.
    expect([...chart.querySelectorAll(".ln-dot")].map((d) => d.getAttribute("class"))).toEqual(["ln-dot c-brass"]);
    expect(tip.querySelector(".tip-row.on")!.textContent).toBe("Graphics card60°C");
    expect(tip.querySelectorAll(".tip-key")).toHaveLength(2);
    expect(chart.querySelector(".ln-cross")).not.toBeNull();
    fireEvent.pointerLeave(chart.closest(".ln")!);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("reads the pointer's moment in the sensor rows, with no card over the chart, and names what each row's bar means", () => {
    const t0 = Date.now() - 60_000;
    const points = Array.from({ length: 30 }, (_, k) => ({ t: t0 + k * 2000, v: [50 + (k % 4), 60] }));
    const lanes = [{ title: "Temperatures", type: "temperature" as const, series: [{ i: 0, cls: "c-ink", name: "Processor" }, { i: 1, cls: "c-brass", name: "Graphics card" }] }];
    const rows = [{ last: 53, min: 50, max: 53 }, { last: 60, min: 60, max: 60 }];
    function Chart() {
      const [cursor, setCursor] = React.useState<number | null>(null);
      return <Lanes points={points} lanes={lanes} t0={t0} t1={t0 + 58_000} cursor={cursor} onCursor={setCursor} rows={rows} />;
    }
    render(<Chart />);
    const chart = screen.getByRole("img", { name: "Temperatures" });
    const table = within(chart.closest(".ln-lane")!.querySelector("table")!);
    fireEvent.pointerMove(chart, { clientX: 42 + 425, clientY: 8 });
    // The rows beside the chart already say every reading at that moment, so no card covers the lines.
    expect(document.querySelector(".tip")).toBeNull();
    expect(table.getAllByRole("columnheader")[1].textContent).toMatch(/^\d+:\d\d:\d\d [AP]M$/);
    // The row for the line the dot is on stands out, and a screen reader hears the moment.
    expect(table.getByRole("rowheader", { name: "Graphics card" }).closest("tr")!.classList.contains("near")).toBe(true);
    expect(table.getByRole("rowheader", { name: "Processor" }).closest("tr")!.classList.contains("near")).toBe(false);
    expect(screen.getByRole("status").textContent).toMatch(/^\d+:\d\d:\d\d [AP]M: Processor 5\d°C, Graphics card 60°C$/);
    fireEvent.pointerLeave(chart.closest(".ln")!);
    expect(screen.queryByRole("status")).toBeNull();
    // The bars by each row are lowest to highest on the chart's own scale, with its two ends named, and a dot for now.
    const head = chart.closest(".ln-lane")!.querySelector("th.ln-track-h")!;
    expect(head.textContent).toMatch(/^\d+°Lowest to highestLast\d+°$/);
  });

  it("keeps the reading up when a finger lifts off a sensor chart, until a tap off the chart", () => {
    const t0 = Date.now() - 60_000;
    const points = Array.from({ length: 30 }, (_, k) => ({ t: t0 + k * 2000, v: [50 + (k % 4)] }));
    const lanes = [{ title: "Temperatures", type: "temperature" as const, series: [{ i: 0, cls: "c-ink", name: "Processor" }] }];
    function Chart() {
      const [cursor, setCursor] = React.useState<number | null>(null);
      return <Lanes points={points} lanes={lanes} t0={t0} t1={t0 + 58_000} cursor={cursor} onCursor={setCursor} rows={[{ last: 53, min: 50, max: 53 }]} />;
    }
    render(<Chart />);
    const chart = screen.getByRole("img", { name: "Temperatures" });
    fireEvent.pointerDown(chart, { clientX: 42 + 425, clientY: 8, pointerType: "touch" });
    expect(screen.getByRole("status").textContent).toMatch(/Processor 5\d°C$/);
    fireEvent.pointerLeave(chart.closest(".ln")!, { pointerType: "touch" });
    expect(screen.getByRole("status").textContent).toMatch(/Processor 5\d°C$/);
    fireEvent.pointerDown(document.body, { pointerType: "touch" });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps a live chart's pointer line under the pointer as the readings slide by", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const start = Date.now();
      const at = (n: number) => Array.from({ length: n }, (_, k) => ({ t: start + k * 2000, v: [50 + (k % 5)] }));
      const lanes = [{ title: "Temperatures", type: "temperature" as const, series: [{ i: 0, cls: "c-ink", name: "Processor" }] }];
      function Chart({ n }: { n: number }) {
        const [cursor, setCursor] = React.useState<number | null>(null);
        return <Lanes points={at(n)} lanes={lanes} t0={start} t1={start + (n - 1) * 2000} cursor={cursor} onCursor={setCursor} live liveSpan={5 * 60_000} rows={[{ last: 50, min: 50, max: 54 }]} />;
      }
      // The line down from the pointer, where it is on screen.
      const crossX = () => {
        const line = screen.getByRole("img", { name: "Temperatures" }).querySelector(".ln-cross")!;
        const m = line.closest("g.ln-move")?.getAttribute("transform")?.match(/matrix\(([^)]*)\)/)?.[1].split(",").map(Number);
        return (m ? m[0] : 1) * Number(line.getAttribute("x1")) + (m ? m[4] : 0);
      };
      vi.setSystemTime(start + 200 * 2000 + 50);
      const { rerender } = render(<Chart n={201} />);
      fireEvent.pointerMove(screen.getByRole("img", { name: "Temperatures" }), { clientX: 42 + 400, clientY: 40 });
      const x0 = crossX();
      for (let k = 0; k < 5; k++) {
        vi.setSystemTime(Date.now() + 2000);
        rerender(<Chart n={202 + k} />);
        expect(Math.abs(crossX() - x0)).toBeLessThan(1);
      }
    } finally { vi.useRealTimers(); }
  });

  it("shows the pointer's line, dot and time only on the chart it's over, and one marker on each row's bar", () => {
    const t0 = Date.now() - 60_000;
    const points = Array.from({ length: 30 }, (_, k) => ({ t: t0 + k * 2000, v: [50 + (k % 4), 60, 48, 52, 56, 30, 20] }));
    const lanes = [
      { title: "Temperatures", type: "temperature" as const, series: [{ i: 0, cls: "c-ink", name: "Package" }, { i: 1, cls: "c-brass", name: "Core max" }],
        more: [{ i: 2, cls: "c-faint", name: "Core 1" }, { i: 3, cls: "c-faint", name: "Core 2" }, { i: 4, cls: "c-faint", name: "Core 3" }] },
      { title: "Usage", type: "load" as const, series: [{ i: 5, cls: "c-ink", name: "Processor" }, { i: 6, cls: "c-brass", name: "Graphics card" }] },
    ];
    const rows = [{ last: 53, min: 50, max: 53 }, { last: 60, min: 60, max: 60 }, { last: 48, min: 48, max: 48 }, { last: 52, min: 52, max: 52 }, { last: 56, min: 56, max: 56 }, { last: 30, min: 30, max: 30 }, { last: 20, min: 20, max: 20 }];
    function Chart() {
      const [cursor, setCursor] = React.useState<number | null>(null);
      return <Lanes points={points} lanes={lanes} t0={t0} t1={t0 + 58_000} cursor={cursor} onCursor={setCursor} rows={rows} />;
    }
    render(<Chart />);
    const temps = screen.getByRole("img", { name: "Temperatures" }), usage = screen.getByRole("img", { name: "Usage" });
    const laneOf = (el: Element) => el.closest<HTMLElement>(".ln-lane")!;
    fireEvent.pointerMove(temps, { clientX: 42 + 425, clientY: 40 });
    // The chart under the pointer has the line, one dot and the time; the other chart has none, and its rows keep saying "Last".
    expect(temps.querySelectorAll(".ln-cross")).toHaveLength(1);
    expect(temps.querySelectorAll(".ln-dot")).toHaveLength(1);
    expect(laneOf(temps).querySelectorAll(".ln-when")).toHaveLength(1);
    expect(usage.querySelectorAll(".ln-cross, .ln-dot")).toHaveLength(0);
    expect(laneOf(usage).querySelectorAll(".ln-when")).toHaveLength(0);
    expect(within(laneOf(usage).querySelector("table")!).getAllByRole("columnheader")[1].textContent).toBe("Last");
    // The cores' row has one marker on its bar, at the highest of them, as its reading says.
    const cores = within(laneOf(temps).querySelector("table")!).getByRole("rowheader", { name: /Cores/ }).closest("tr")!;
    expect(cores.querySelectorAll(".ln-now")).toHaveLength(1);
    // Moving onto the rows puts the chart's card away, and the bar's own card shows.
    fireEvent.pointerMove(cores.querySelector(".ln-track span")!, { clientX: 42 + 425, clientY: 300 });
    fireEvent.pointerEnter(cores.querySelector(".ln-track span")!, { pointerType: "mouse" });
    expect(document.querySelectorAll(".tip")).toHaveLength(1);
    expect(document.querySelector(".tip")!.textContent).toMatch(/^Cores(Slows down at\d+°C|Range48°C to 56°C)/);
  });

  it("lists what a search finds with a box to tick each, ticks every one found at once, and charts the ticked ones", () => {
    const t0 = Date.now() - 60_000;
    const s = (part: string, type: "temperature" | "load", name: string) => ({ id: `${part}-${name}`, hw: part as "cpu", hwName: "", type, name, part });
    const sensors = [s("cpu", "temperature", "CPU Package"), s("cpu", "temperature", "CPU Core #1"), s("cpu", "temperature", "CPU Core #2"), s("cpu", "load", "CPU Core #1"), s("gpu", "temperature", "GPU Core"), s("gpu", "load", "GPU Fan")];
    const points = Array.from({ length: 30 }, (_, k) => ({ t: t0 + k * 2000, v: [55, 52, 54, 20, 61, 30] }));
    const r = { sensors, points, full: true, parts: [{ id: "cpu", name: "Processor", sensors: [0, 1, 2, 3], lead: 0 }, { id: "gpu", name: "Graphics card", sensors: [4, 5], lead: 4 }] };
    render(<AllSensors r={r} from={t0} to={t0 + 60_000} limits={{}} />);
    const find = screen.getByRole("combobox", { name: "Find a sensor" });
    fireEvent.focus(find);
    fireEvent.change(find, { target: { value: "core" } });
    const list = screen.getByRole("dialog", { name: "Sensors" });
    // Each part's matches under its name, each with its reading now.
    expect(within(list).getAllByRole("group").map((g) => g.querySelector("legend")?.textContent)).toEqual(["Processor", "Graphics card"]);
    const boxes = () => within(list).getAllByRole("checkbox");
    expect(boxes().map((b) => b.closest("label")!.textContent)).toEqual(["Select all 4 found", "Core 152°C", "Core 254°C", "Core 120%", "Core61°C"]);
    // One box ticks all four; the charts then show just those, a chart per part and kind.
    fireEvent.click(within(list).getByRole("checkbox", { name: "Select all 4 found" }));
    expect(boxes().every((b) => (b as HTMLInputElement).checked)).toBe(true);
    screen.getByText("picked", { exact: false });
    expect(screen.getAllByRole("img").map((i) => i.getAttribute("aria-label"))).toEqual(["Processor, temperatures", "Processor, usage", "Graphics card, temperatures"]);
    // Untick one, then add one from another search: the ticked ones stay ticked.
    fireEvent.click(within(list).getByRole("checkbox", { name: /^Core 2/ }));
    fireEvent.change(find, { target: { value: "fan" } });
    fireEvent.click(within(screen.getByRole("dialog", { name: "Sensors" })).getByRole("checkbox", { name: /^Fan/ }));
    expect(screen.getByText(/picked/).textContent).toBe("4 pickedClear");
    const names = screen.getAllByRole("rowheader").map((h) => h.textContent);
    expect(names).toEqual(["Core 1", "Core 1", "Core", "Fan"]);
    // Escape closes the list, and Clear goes back to the whole PC.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Sensors" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    fireEvent.change(find, { target: { value: "" } });
    screen.getByRole("region", { name: "Parts" });
  });

  it("doesn't say a card came close to a limit Rig only guessed, and names the guess as one", () => {
    const t0 = Date.now() - 3 * 864e5;
    const sensors = [{ id: "gpu-c", hw: "gpu" as const, hwName: "", type: "temperature" as const, name: "GPU Core", part: "gpu" }];
    const points = Array.from({ length: 432 }, (_, k) => ({ t: t0 + k * 600_000, v: [k === 200 ? 87 : 60 + (k % 5)] }));
    const r = { sensors, points, full: true, parts: [{ id: "gpu", name: "Graphics card", sensors: [0], lead: 0 }] };
    render(<AllSensors r={r} from={t0} to={t0 + 3 * 864e5} limits={{ gpu: 88, gpuGuess: true }} />);
    const row = within(screen.getByRole("region", { name: "Parts" })).getAllByRole("button")[0];
    within(row).getByText(/^Highest 87°C at [A-Z][a-z]{2} \d+:\d+ [AP]M$/);
    within(row).getByText("Calm");
    expect(row.textContent).toContain("slows down at about 88°C");
    expect(document.querySelector(".chart-limit-label")!.textContent).toBe("Usual limit, about 88°C");
  });

  it("says in words how near its limit a part's highest came, and names the limit on the chart", () => {
    const t0 = Date.now() - 3 * 864e5;
    const sensors = [{ id: "cpu-p", hw: "cpu" as const, hwName: "", type: "temperature" as const, name: "CPU Package", part: "cpu" }];
    // A reading every 10 minutes for three days, the processor peaking at 87°C, a degree under its 88°C limit.
    const points = Array.from({ length: 432 }, (_, k) => ({ t: t0 + k * 600_000, v: [k === 200 ? 87 : 60 + (k % 5)] }));
    const r = { sensors, points, full: true, parts: [{ id: "cpu", name: "Processor", sensors: [0], lead: 0 }] };
    render(<AllSensors r={r} from={t0} to={t0 + 3 * 864e5} limits={{ cpu: 88 }} marks={[{ t: t0 + 864e5, look: true }]} />);
    const row = within(screen.getByRole("region", { name: "Parts" })).getAllByRole("button")[0];
    // Over days, a moment says its day too.
    within(row).getByText(/^Highest 87°C at [A-Z][a-z]{2} \d+:\d+ [AP]M, 1° under its limit$/);
    // The word for how it's doing agrees: it came close, it isn't "as usual".
    within(row).getByText("Came close to its limit");
    expect(document.querySelector(".chart-limit-label")!.textContent).toBe("88°C limit");
    // The closer look's grey line has a key.
    screen.getByText("Rig took a closer look");

    // The chart reads from the keyboard: the arrows step through the readings, each with its day and time.
    const svg = document.querySelector<SVGSVGElement>(".ln-svg")!;
    expect(svg.getAttribute("tabindex")).toBe("0");
    fireEvent.keyDown(svg, { key: "ArrowRight" });
    const tip = screen.getByRole("status");
    expect(tip.textContent).toMatch(/^[A-Z][a-z]{2} \d+:\d+ [AP]M.*\d+°C$/);
    const first = tip.textContent;
    fireEvent.keyDown(svg, { key: "ArrowRight" });
    expect(screen.getByRole("status").textContent).not.toBe(first);
    expect(screen.getByRole("columnheader", { name: /^[A-Z][a-z]{2} \d+:\d+ [AP]M$/ })).toBeTruthy();
    fireEvent.keyDown(svg, { key: "Escape" });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("opens the whole PC on a row per part, and one picker shows a part's every sensor or one reading across every part", () => {
    const t0 = Date.now() - 5 * 60_000;
    const s = (hw: "cpu" | "gpu", part: string, type: "temperature" | "load", name: string) => ({ id: `${part}-${name}`, hw, hwName: "", type, name, part });
    const sensors = [s("cpu", "cpu", "temperature", "CPU Package"), s("cpu", "cpu", "load", "CPU Total"), s("gpu", "gpu", "temperature", "GPU Core"), s("gpu", "gpu", "load", "GPU Core")];
    // A reading every 2 s for five minutes, the processor peaking at 81°C a minute in.
    const points = Array.from({ length: 150 }, (_, k) => ({ t: t0 + k * 2000, v: [k === 30 ? 81 : 55 + (k % 4), 20 + (k % 7), 60 + (k % 3), 90] }));
    const r = { sensors, points, full: true, parts: [{ id: "cpu", name: "Processor", sensors: [0, 1], lead: 0 }, { id: "gpu", name: "Graphics card", sensors: [2, 3], lead: 2 }] };
    render(<AllSensors r={r} from={t0} to={t0 + 5 * 60_000} limits={{ cpu: 95 }} live />);

    // The whole PC: a row per part with its reading now, its lowest to highest and its highest with the time.
    const parts = screen.getByRole("region", { name: "Parts" });
    const rows = within(parts).getAllByRole("button");
    expect(rows.map((b) => b.querySelector("b")?.textContent)).toEqual(["Processor", "Graphics card"]);
    within(rows[0]).getByText(/^Highest 81°C at \d+:\d+:\d+ [AP]M$/);
    // A part that's fine says so, quietly, with no week to compare it with.
    within(rows[0]).getByText("Calm");
    // The track's figures are in its card, not in a key and a sentence on every row. Tab reaches them.
    expect(within(parts).queryByText("Past its limit")).toBeNull();
    expect(rows[0].querySelector(".pbp-week")!.textContent).toBe("");
    fireEvent.focus(rows[0]);
    expect(document.querySelector(".tip")!.textContent).toMatch(/^ProcessorNow5\d°CLowest to highest55°C to 81°CSlows down at95°C$/);
    fireEvent.blur(rows[0]);
    expect(document.querySelector(".tip")).toBeNull();
    // A screen reader still hears the stretch and the limit with the row.
    expect(rows[0].textContent).toMatch(/55°C to 81°C, slows down at 95°C/);

    // One button opens a menu with two sides: Parts, with each part's reading now, and Readings across every part.
    const button = screen.getByRole("button", { name: "Show Whole PC" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const menu = screen.getByRole("dialog", { name: "Show" });
    expect(within(menu).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Parts", "Readings"]);
    expect(within(menu).getByRole("tab", { name: "Parts" }).getAttribute("aria-selected")).toBe("true");
    const items = () => within(menu).getAllByRole("menuitemradio");
    expect(items().map((o) => o.textContent)).toEqual(["Whole PC", "Processor56°C", "Graphics card62°C"]);
    expect(items()[0].getAttribute("aria-checked")).toBe("true");
    fireEvent.click(within(menu).getByRole("tab", { name: "Readings" }));
    expect(items().map((o) => o.textContent)).toEqual(["Temperatures2 parts", "Usage2 parts"]);
    // One kind of reading: a chart for each part, named for the part, and no part rows. The menu closes.
    fireEvent.click(items()[0]);
    expect(screen.queryByRole("dialog", { name: "Show" })).toBeNull();
    screen.getByRole("button", { name: "Show Temperatures, every part" });
    expect(screen.queryByRole("region", { name: "Parts" })).toBeNull();
    chart("Processor");
    chart("Graphics card");
    expect(screen.queryByRole("img", { name: "Usage" })).toBeNull();
    // It opens again on the Readings side, and Escape closes it without a change.
    fireEvent.click(screen.getByRole("button", { name: /^Show / }));
    expect(within(screen.getByRole("dialog", { name: "Show" })).getByRole("tab", { name: "Readings" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Show" })).toBeNull();

    // A part's row opens every reading of that part.
    show("Whole PC");
    fireEvent.click(within(screen.getByRole("region", { name: "Parts" })).getAllByRole("button")[1]);
    screen.getByRole("button", { name: "Show Graphics card" });
    chart("Temperatures");
    chart("Usage");
    expect(screen.queryByRole("region", { name: "Parts" })).toBeNull();
  });

  it("names each of a laptop's parts on its own, with its battery's charge and drain instead of a highest", async () => {
    localStorage.setItem("rig.pc", "demo-pebble");
    render(<RigApp client={new DemoClient()} />);
    await screen.findByText(/Things to look at/i);
    await open("logs");
    fireEvent.click(await screen.findByRole("button", { name: "Now" }));
    const parts = await screen.findByRole("region", { name: "Parts" }, { timeout: 10000 });
    const row = (name: string) => within(within(parts).getAllByRole("button").find((b) => b.querySelector("b")?.textContent === name)!);
    // Each row names its part and nothing under it: no line on what the part does.
    for (const name of within(parts).getAllByRole("button").map((b) => b.querySelector(".pbp-name")!)) expect(name.children).toHaveLength(1);
    expect(within(parts).queryByText("Keep the laptop cool")).toBeNull();
    // The fans' unit sits small beside the figure, so it keeps clear of the track.
    expect(row("Fans").getByText("rpm").tagName).toBe("SMALL");
    const battery = row("Battery");
    expect(battery.getByText("On battery")).toBeTruthy();
    expect(battery.getByText(/^Drawing \d+(\.\d)? W$/)).toBeTruthy();
    expect(battery.queryByText("Calm")).toBeNull();
    expect(battery.queryByText(/^Highest/)).toBeNull();
  });

  it("says how low a battery ran over a past stretch, and whether it ran down", () => {
    const t0 = Date.now() - 60 * 60_000;
    const sensors = [{ id: "b", hw: "battery" as const, hwName: "", type: "level" as const, name: "Charge Level", part: "battery" }];
    const points = Array.from({ length: 60 }, (_, k) => ({ t: t0 + k * 60_000, v: [100 - k] }));
    const r = { sensors, points, full: true, parts: [{ id: "battery", name: "Battery", sensors: [0], lead: 0 }] };
    render(<AllSensors r={r} from={t0} to={t0 + 60 * 60_000} limits={{}} device={{ laptop: true }} />);
    const row = within(within(screen.getByRole("region", { name: "Parts" })).getByRole("button"));
    row.getByText("41% to 100%");
    row.getByText("Ran down");
    row.getByText(/^Lowest 41% at /);
  });

  it("draws a part's charts tall, with readings a couple of seconds apart smoothed into a calm line", () => {
    // On a whole minute, so the stretch starts and ends on whole buckets.
    const t0 = Math.floor(Date.now() / 60_000) * 60_000 - 5 * 60_000;
    const sensors = [{ id: "t", hw: "cpu" as const, hwName: "", type: "temperature" as const, name: "CPU Package", part: "cpu" }];
    const points = Array.from({ length: 150 }, (_, k) => ({ t: t0 + k * 2000, v: [k % 2 ? 50 : 60] }));
    const r = { sensors, points, full: true, parts: [{ id: "cpu", name: "Processor", sensors: [0], lead: 0 }] };
    render(<AllSensors r={r} from={t0} to={t0 + 5 * 60_000} limits={{}} />);
    show("Processor");
    const chart = screen.getByRole("img", { name: "Temperatures" });
    expect(Number(chart.getAttribute("height") ?? chart.querySelector("svg")?.getAttribute("height"))).toBeGreaterThanOrEqual(150);
    const d = chart.querySelector("path.ln-line")!.getAttribute("d") ?? "";
    const ys = [...d.matchAll(/[ML]-?[\d.]+,(-?[\d.]+)/g)].map((m) => Number(m[1]));
    // Far fewer points than readings, and none at the 50 and 60 it flips between: an even line through the middle.
    expect(ys.length).toBeLessThan(points.length / 3);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(10);
  });

  it("draws a line from the first few readings, before there are enough to smooth", () => {
    const t0 = Math.floor(Date.now() / 60_000) * 60_000 - 5 * 60_000;
    const sensors = [{ id: "t", hw: "cpu" as const, hwName: "", type: "temperature" as const, name: "CPU Package", part: "cpu" }];
    // Rig has just opened: four readings, six seconds' worth.
    const points = [0, 2000, 4000, 6000].map((d, k) => ({ t: t0 + 4 * 60_000 + d, v: [50 + k] }));
    const r = { sensors, points, full: true, parts: [{ id: "cpu", name: "Processor", sensors: [0], lead: 0 }] };
    render(<AllSensors r={r} from={t0} to={t0 + 5 * 60_000} limits={{}} />);
    show("Processor");
    const d = screen.getByRole("img", { name: "Temperatures" }).querySelector("path.ln-line")!.getAttribute("d") ?? "";
    expect(d.match(/L/g) ?? []).toHaveLength(3);
  });

  it("opens a drive's readings without freezing, with a few round steps up its transfer chart", () => {
    // A drive's transfer rates are in bytes a second, so hundreds of millions; stepping up them by a fixed 20 froze the page.
    const t0 = Date.now() - 60_000;
    const ssd = (name: string, type: "temperature" | "throughput" | "data") => ({ id: name, hw: "storage" as const, hwName: "", type, name, part: "ssd" });
    const sensors = [ssd("Temperature", "temperature"), ssd("Read Rate", "throughput"), ssd("Write Rate", "throughput"), ssd("Data Written", "data")];
    const points = Array.from({ length: 30 }, (_, k) => ({ t: t0 + k * 2000, v: [39, (k % 5) * 120e6, 3.5e9, 41_250] }));
    const r = { sensors, points, full: true, parts: [{ id: "ssd", name: "Storage", sensors: [0, 1, 2, 3], lead: 0 }] };
    render(<AllSensors r={r} from={t0} to={t0 + 60_000} limits={{}} />);
    show("Storage");
    const steps = (name: string) => [...chart(name).querySelectorAll("text.chart-tick")].map((t) => t.textContent);
    const transfer = steps("Transfer");
    expect(transfer.length).toBeGreaterThan(1);
    expect(transfer.length).toBeLessThanOrEqual(6);
    expect(transfer.every((x) => /B\/s$/.test(x ?? ""))).toBe(true);
    expect(steps("Data").length).toBeLessThanOrEqual(6);
  });

  it("labels the start and end of a chart with only a few readings", () => {
    const t0 = new Date(2026, 10, 17, 21, 0, 3).getTime();
    const points = [0, 2000, 4000].map((d, i) => ({ t: t0 + d, cpu: 60 + i, gpu: null, busy: false }));
    render(<LineChart points={points} series={[{ key: "cpu", cls: "gpu" }]} label="Short" />);
    const ticks = [...screen.getByRole("img", { name: "Short" }).querySelectorAll("text.chart-tick")].map((t) => t.textContent ?? "");
    const times = ticks.filter((x) => /\d:\d\d/.test(x));
    expect(times).toHaveLength(2);
    expect(times[0]).not.toBe(times[1]);
  });

  it("groups repeats and names each group for its count", () => {
    const t = Date.now();
    const ev = (n: number, source: string, id: number, level: "critical" | "error" | "warning", message = "") => ({ t: t - n * 36e5, log: "System" as const, source, id, level, message });
    const events = cleanEvents([
      ev(1, "Application Error", 1000, "error", "Faulting application name: game.exe, version: 1"),
      ev(2, "Application Error", 1000, "error", "Faulting application name: game.exe, version: 1"),
      ev(3, "Application Error", 1000, "error", "Faulting application name: game.exe, version: 1"),
      ev(4, "Microsoft-Windows-WER-SystemErrorReporting", 1001, "error"),
      ev(5, "Microsoft-Windows-WHEA-Logger", 19, "warning"),
    ]);
    const groups = highlights(events, "Box");
    expect(groups.map((g) => [g.title, g.short, g.events.length])).toEqual([["Windows crashed (blue screen)", "Blue screen", 1], ["game crashed", "game crashes", 3]]);
    expect(highlights(events.slice(4), "Box")).toEqual([]);
  });

  it("keeps updates and installs out of what went wrong, but names them", () => {
    const [install] = cleanEvents([{ t: Date.now(), log: "System", source: "Microsoft-Windows-UserPnp", id: 20001, level: "info", message: "Driver Management concluded the process to install driver nv_dispig.inf_amd64_1\\nv_dispig.inf for Device Instance ID PCI\\VEN_10DE with the following status: 0x0." }]);
    expect(highlights([install], "Box")).toEqual([]);
    expect(eventTitle(install)).toBe("Installed the NVIDIA graphics driver");
    expect(kindWord(install.kind)).toBe("Update or install");
  });
});
