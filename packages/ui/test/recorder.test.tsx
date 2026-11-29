// A recording someone starts and Rig's background log are two different things, and every place they show keeps them
// apart: a recording runs only while Rig is open and is the only red; the background log keeps going while Rig is closed.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient } from "@rig/core/demo";
import type { RecorderStatus } from "@rig/core";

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
  const w = { ask: null as null | (() => boolean), closed: false, onRequest(fn: () => boolean) { w.ask = fn; return () => { w.ask = null; }; }, close: async () => { w.closed = true; } };
  return w;
}

const recCard = () => within(screen.getByRole("region", { name: "Recording · runs while Rig is open" }));
const logCard = () => within(screen.getByRole("region", { name: "Background log · runs even when Rig is closed" }));
const block = () => within(screen.getByRole("group", { name: "Recorder" }));

async function start(host: object) {
  render(<RigApp client={new DemoClient()} host={host} />);
  await screen.findByText(/Things to look at/i);
}

describe("Recording and the background log", () => {
  it("shows them side by side on Logs, each saying when it runs", async () => {
    await start({ thisPC: () => "demo-atlas", recorder: fakeRecorder({ supported: true, service: "running", lastT: Date.now() - 20_000, days: 12 }) });
    await go("logs");
    await recCard().findByText("No recording");
    recCard().getByText(/Keep Rig open while it runs/);
    await logCard().findByText("Background log is on");
    logCard().getByText(/^Even when Rig is closed · every 30 s · last wrote \d+ s ago · kept 12 days$/);
    // The background log is a ring, never the red dot.
    logCard().getByRole("img", { name: "Background log on" });
    expect(logCard().queryByRole("img", { name: "Recording" })).toBeNull();
  });

  it("starts a recording from Record, with only how long to pick, and shows it in the sidebar too", async () => {
    await start({ thisPC: () => "demo-atlas", recorder: fakeRecorder({ supported: true, service: "running", lastT: Date.now() }) });
    await go("logs");
    fireEvent.click(await recCard().findByRole("button", { name: "Record" }));
    const menu = await screen.findByRole("menu", { name: "Start a recording" });
    expect(within(menu).getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["15 minutes", "30 minutes", "1 hour"]);
    within(menu).getByText("Runs while Rig is open");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "15 minutes" }));
    await recCard().findByText(/^Recording · \d+ min left$/);
    // The sidebar block: the recording with Stop on top, the background log under it.
    await block().findByText(/^\d+ min left$/);
    block().getByRole("button", { name: "Stop" });
    block().getByText("On");
    fireEvent.click(block().getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(recCard().queryByText(/^Recording · /)).toBeNull());
    await block().findByText("None running");
  });

  it("turns the background log on from Logs when it's off", async () => {
    const recorder = fakeRecorder({ supported: true, service: null });
    await start({ thisPC: () => "demo-atlas", recorder });
    await go("logs");
    await logCard().findByText("Background log is off");
    logCard().getByText(/Turn on to keep a record while Rig is closed/);
    fireEvent.click(logCard().getByRole("button", { name: "Turn on" }));
    await logCard().findByText("Background log is on");
    expect(recorder.set).toHaveBeenCalledWith(true);
  });

  it("restarts a background log that stopped, without turning it off first", async () => {
    const recorder = fakeRecorder({ supported: true, service: "stopped", lastT: Date.now() - 2 * 864e5 });
    await start({ thisPC: () => "demo-atlas", recorder });
    await go("logs");
    await logCard().findByText("Background log stopped");
    logCard().getByText("It last wrote 2 days ago, so nothing is kept while Rig is closed.");
    fireEvent.click(logCard().getByRole("button", { name: "Restart" }));
    await logCard().findByText("Background log is on");
    expect(recorder.set).toHaveBeenCalledTimes(1);
    expect(recorder.set).toHaveBeenCalledWith(true);
  });

  it("leaves the background log out when the PC on screen isn't the one Rig runs on", async () => {
    await start({ thisPC: () => "somewhere-else", recorder: fakeRecorder({ supported: true, service: "running", lastT: Date.now() }) });
    await go("logs");
    await recCard().findByText("No recording");
    recCard().getByText(/Keep Rig on Atlas open while it runs/);
    expect(screen.queryByRole("region", { name: "Background log · runs even when Rig is closed" })).toBeNull();
  });

  it("asks before Rig's window closes on a running recording, and says the background log keeps going", async () => {
    const win = fakeWindow();
    await start({ thisPC: () => "demo-atlas", closing: win, recorder: fakeRecorder({ supported: true, service: "running", lastT: Date.now() }) });
    await go("logs");
    // Nothing running: the window just closes.
    await waitFor(() => expect(win.ask).not.toBeNull());
    expect(win.ask!()).toBe(false);

    fireEvent.click(await recCard().findByRole("button", { name: "Record" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "30 minutes" }));
    await recCard().findByText(/^Recording · /);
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
