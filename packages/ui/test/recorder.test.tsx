// A recording someone starts and Rig's background log, shown quietly: nothing when nothing is happening, one line at the
// foot of the sidebar when a recording runs, waits, just finished, or the background log stopped. Record is on Logs.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { RecorderStatus, RecordingInfo } from "@rig/core";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

async function go(route: string) {
  await act(async () => { location.hash = route; window.dispatchEvent(new HashChangeEvent("hashchange")); });
}

/** A background recorder that answers with whatever status the test sets. */
function fakeRecorder(status: RecorderStatus) {
  const r = { status: async () => r.now, set: vi.fn(async (on: boolean) => { r.now = on ? { ...r.now, service: "running", lastT: Date.now() } : { ...r.now, service: null }; }), now: status };
  return r;
}

/** A window that can be asked to close, as the desktop app's is. */
function fakeWindow() {
  const w = { ask: null as null | (() => boolean), closed: false, onRequest(fn: (why: "close" | "quit") => boolean) { w.ask = () => fn("close"); return () => { w.ask = null; }; }, close: async () => { w.closed = true; } };
  return w;
}

const line = () => within(screen.getByLabelText("Recorder"));
const findLine = async () => within(await screen.findByLabelText("Recorder"));
const noLine = () => expect(screen.queryByLabelText("Recorder")).toBeNull();

async function start(host: object) {
  render(<RigApp client={new DemoClient()} host={host} />);
  await screen.findByText(/Things to look at/i);
}

describe("Recording and the background log, kept quiet", () => {
  it("shows nothing when nothing is happening, with no recording cards on Logs", async () => {
    await start({ thisPC: () => "demo-atlas", recorder: fakeRecorder({ supported: true, service: "running", lastT: Date.now() - 20_000, days: 12 }) });
    await go("logs");
    await screen.findByRole("button", { name: "Record" });
    noLine();
    expect(screen.queryByText(/runs while Rig is open/)).toBeNull();
    expect(screen.queryByText(/Background log/)).toBeNull();
  });

  it("starts a recording from Record on Logs, then shows one line in the sidebar with Stop", async () => {
    await start({ thisPC: () => "demo-atlas", recorder: fakeRecorder({ supported: true, service: "running", lastT: Date.now() }) });
    await go("logs");
    fireEvent.click(await screen.findByRole("button", { name: "Record" }));
    const menu = await screen.findByRole("menu", { name: "Start a recording" });
    expect(within(menu).getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["15 minutes", "30 minutes", "1 hour"]);
    expect(within(menu).queryByText(/while Rig is open/)).toBeNull();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "15 minutes" }));
    await (await findLine()).findByText(/^\d+ min left$/);
    line().getByRole("img", { name: "Recording" });
    // One at a time: Record steps aside while it runs, and the running background log isn't mentioned.
    expect(screen.queryByRole("button", { name: "Record" })).toBeNull();
    expect(screen.queryByText(/Background log/)).toBeNull();
    fireEvent.click(line().getByRole("button", { name: "Stop" }));
    // Stopped by hand: the line goes, and Record is back.
    await waitFor(noLine);
    await screen.findByRole("button", { name: "Record" });
  });

  it("says when a recording ran to its end in the last hour, with its page a click away", async () => {
    const client = new DemoClient();
    const watch = client.watchRecordings.bind(client);
    const t = Date.now();
    const done: RecordingInfo = {
      id: "rec-done", reason: "A recording you started from Logs.", question: "", minutes: 15, capture: ["events"], by: "you",
      createdAt: new Date(t - 20 * 6e4).toISOString(), pcId: "demo-atlas", state: "done", intervalMs: 5000,
      startedAt: t - 20 * 6e4, endsAt: t - 5 * 6e4, finishedAt: t - 5 * 6e4, sampleCount: 180, eventCount: 0,
    };
    client.watchRecordings = (id, cb) => watch(id, (list) => cb([done, ...list]));
    render(<RigApp client={client} host={{ thisPC: () => "demo-atlas" }} />);
    await screen.findByText(/Things to look at/i);
    await (await findLine()).findByText("Recording done");
    line().getByRole("img", { name: "Recording done" });
    line().getByRole("button", { name: "See it" });
  });

  it("says when the background log has stopped, and restarts it without turning it off first", async () => {
    const recorder = fakeRecorder({ supported: true, service: "stopped", lastT: Date.now() - 2 * 864e5 });
    await start({ thisPC: () => "demo-atlas", recorder });
    await (await findLine()).findByText("Background log stopped");
    fireEvent.click(line().getByRole("button", { name: "Restart" }));
    await waitFor(noLine);
    expect(recorder.set).toHaveBeenCalledTimes(1);
    expect(recorder.set).toHaveBeenCalledWith(true);
  });

  it("says nothing about a background log that's off, or on another PC", async () => {
    await start({ thisPC: () => "demo-atlas", recorder: fakeRecorder({ supported: true, service: null }) });
    await go("logs");
    await screen.findByRole("button", { name: "Record" });
    noLine();
    cleanup();
    location.hash = "";
    await start({ thisPC: () => "somewhere-else", recorder: fakeRecorder({ supported: true, service: "stopped", lastT: Date.now() }) });
    await go("logs");
    await screen.findByRole("button", { name: "Record" });
    noLine();
  }, 15000);

  it("asks to turn on the background log before a recording, since recordings are kept there", async () => {
    const recorder = fakeRecorder({ supported: true, service: null });
    await start({ thisPC: () => "demo-atlas", recorder });
    await go("logs");
    fireEvent.click(await screen.findByRole("button", { name: "Record" }));
    const menu = await screen.findByRole("menu", { name: "Start a recording" });
    within(menu).getByText("Recordings are kept by the background log");
    expect(within(menu).getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["Turn on the background log"]);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Turn on the background log" }));
    await waitFor(() => expect(within(menu).getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["15 minutes", "30 minutes", "1 hour"]));
    expect(recorder.set).toHaveBeenCalledWith(true);
  });

  it("lets Rig's window close on a recording the background log keeps, since it goes on without Rig", async () => {
    const client = new DemoClient();
    const watch = client.watchRecordings.bind(client);
    const t = Date.now();
    const kept: RecordingInfo = {
      id: "rec-log", reason: "A recording you started from Logs.", question: "", minutes: 30, capture: ["events"], by: "you",
      createdAt: new Date(t - 6e4).toISOString(), pcId: "demo-atlas", state: "recording", intervalMs: 5000, kept: "log",
      startedAt: t - 6e4, endsAt: t + 29 * 6e4, sampleCount: 12, eventCount: 0,
    };
    client.watchRecordings = (id, cb) => watch(id, (list) => cb([kept, ...list]));
    const win = fakeWindow();
    render(<RigApp client={client} host={{ thisPC: () => "demo-atlas", closing: win, recorder: fakeRecorder({ supported: true, service: "running", lastT: t }) }} />);
    await screen.findByText(/Things to look at/i);
    await (await findLine()).findByText("29 min left");
    await waitFor(() => expect(win.ask).not.toBeNull());
    expect(win.ask!()).toBe(false);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks before Rig's window closes on a running recording, and says the background log keeps going", async () => {
    const win = fakeWindow();
    await start({ thisPC: () => "demo-atlas", closing: win, recorder: fakeRecorder({ supported: true, service: "running", lastT: Date.now() }) });
    await go("logs");
    // Nothing running: the window just closes.
    await waitFor(() => expect(win.ask).not.toBeNull());
    expect(win.ask!()).toBe(false);

    fireEvent.click(await screen.findByRole("button", { name: "Record" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "30 minutes" }));
    await (await findLine()).findByText(/^\d+ min left$/);
    let kept = false;
    act(() => { kept = win.ask!(); });
    expect(kept).toBe(true);
    const dialog = await screen.findByRole("dialog", { name: "Your recording will pause" });
    within(dialog).getByText(/Rig only records while it's open\. Your recording has \d+ min left\. Reopen Rig before .* and it picks up where it left off\. The background log keeps going\./);
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep Rig open" }));
    expect(screen.queryByRole("dialog", { name: "Your recording will pause" })).toBeNull();
    expect(win.closed).toBe(false);

    act(() => { win.ask!(); });
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Your recording will pause" })).getByRole("button", { name: "Close anyway" }));
    await waitFor(() => expect(win.closed).toBe(true));
  });
});
