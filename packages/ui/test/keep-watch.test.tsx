// Closing Rig's window in the desktop app: the first time it asks whether to keep watching, keeps the answer, and
// Settings changes it. The window's own side is apps/desktop/test/closing.test.ts.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoClient, DemoScreen, demoNativeCards, demoProposal } from "@rig/core/demo";
import { ComputerGate, MemoryStore, PERMISSIONS_KEY, type RecordingInfo } from "@rig/core";
import type { KeepChoice } from "../src";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
afterEach(() => cleanup());

const TITLE = "Keep watching for heat and crashes when Rig is closed?";

/** The desktop app's window: `press` is its X, and `at` where it ended up. */
function fakeWindow(choice: KeepChoice, o: { able?: boolean; starts?: boolean } = {}) {
  let ask: ((why: "close" | "hide" | "quit") => boolean) | null = null;
  const fans = new Set<() => void>();
  const w = {
    at: "open" as "open" | "by the clock" | "gone", choice, starts: o.starts ?? false, holds: false,
    async press() {
      await waitFor(() => expect(ask).not.toBeNull());
      // As apps/desktop/src/closing.ts does: with Keep watching on, the X hides the window.
      const hides = w.choice === "watch" && (o.able ?? true);
      await act(async () => { if (!ask!(hides ? "hide" : "close")) w.at = hides ? "by the clock" : "gone"; });
    },
    host: {
      thisPC: () => "demo-atlas",
      autostart: { get: async () => w.starts, set: async (on: boolean) => { w.starts = on; } },
      closing: {
        onRequest(fn: (why: "close" | "hide" | "quit") => boolean) { ask = fn; return () => { ask = null; }; },
        close: async () => { w.at = "gone"; },
        keep: {
          get: () => w.choice, able: () => o.able ?? true,
          subscribe(fn: () => void) { fans.add(fn); return () => { fans.delete(fn); }; },
          set: async (c: "watch" | "quit") => { w.choice = c; fans.forEach((f) => f()); },
          tuck: async () => { w.at = "by the clock"; },
          hold: (on: boolean) => { w.holds = on; }, show: () => {},
          quit: async () => { if (!ask?.("quit")) w.at = "gone"; },
        },
      },
    },
  };
  return w;
}

async function start(w: ReturnType<typeof fakeWindow>, client = new DemoClient()) {
  render(<RigApp client={client} host={w.host} />);
  await screen.findByText(/Things to look at/i);
}

/** Asks Rig to use an app, and waits for its first question. */
async function useApp() {
  await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  const box = await screen.findByRole("textbox", { name: "Message" });
  fireEvent.change(box, { target: { value: "Turn on night light" } });
  fireEvent.keyDown(box, { key: "Enter" });
  await screen.findByRole("region", { name: "Let Rig look at Settings?" }, { timeout: 10_000 });
}

/** A PC on which Rig is making a change until `done`. */
function changing() {
  const client = new DemoClient();
  let on = true;
  const fans = new Set<() => void>();
  Object.assign(client, { making: { get: () => on, subscribe(fn: () => void) { fans.add(fn); return () => { fans.delete(fn); }; } } });
  return { client, done: () => act(async () => { on = false; fans.forEach((f) => f()); }) };
}

/** A recording the app keeps itself, which pauses when Rig quits. */
function recording() {
  const client = new DemoClient(), watch = client.watchRecordings.bind(client), t = Date.now();
  const r: RecordingInfo = {
    id: "rec-app", reason: "A recording you started from Logs.", question: "", minutes: 30, capture: ["events"], by: "you",
    createdAt: new Date(t - 6e4).toISOString(), pcId: "demo-atlas", state: "recording", intervalMs: 5000,
    startedAt: t - 6e4, endsAt: t + 29 * 6e4, sampleCount: 12, eventCount: 0,
  };
  client.watchRecordings = (id, cb) => watch(id, (list) => cb([r, ...list]));
  return client;
}

describe("Closing Rig's window", () => {
  it("asks the first time, and Keep watching puts Rig by the clock without starting it with Windows unasked", async () => {
    const w = fakeWindow(null);
    await start(w);
    await w.press();
    const box = await screen.findByRole("dialog", { name: TITLE });
    expect(w.at).toBe("open");
    expect((within(box).getByRole("checkbox", { name: /Start Rig with Windows/ }) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(within(box).getByRole("button", { name: "Keep watching" }));
    await waitFor(() => expect(w.at).toBe("by the clock"));
    expect(w.choice).toBe("watch");
    expect(w.starts).toBe(false);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("starts Rig with Windows too when that's ticked, and doesn't offer it where it's on", async () => {
    const w = fakeWindow(null);
    await start(w);
    await w.press();
    const box = await screen.findByRole("dialog", { name: TITLE });
    fireEvent.click(within(box).getByRole("checkbox"));
    fireEvent.click(within(box).getByRole("button", { name: "Keep watching" }));
    await waitFor(() => expect(w.at).toBe("by the clock"));
    expect(w.starts).toBe(true);
    cleanup();
    const on = fakeWindow(null, { starts: true });
    await start(on);
    await on.press();
    expect(within(await screen.findByRole("dialog", { name: TITLE })).queryByRole("checkbox")).toBeNull();
  });

  it("Quit closes Rig and isn't asked again", async () => {
    const w = fakeWindow(null);
    await start(w);
    await w.press();
    fireEvent.click(within(await screen.findByRole("dialog", { name: TITLE })).getByRole("button", { name: "Quit" }));
    await waitFor(() => expect(w.at).toBe("gone"));
    expect(w.choice).toBe("quit");
    w.at = "open";
    await w.press();
    expect(w.at).toBe("gone");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Escape leaves Rig open with nothing chosen, and closing again with the question up just closes", async () => {
    const w = fakeWindow(null);
    await start(w);
    await w.press();
    await screen.findByRole("dialog", { name: TITLE });
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect([w.at, w.choice]).toEqual(["open", null]);
    await w.press();
    await screen.findByRole("dialog", { name: TITLE });
    await w.press();
    expect([w.at, w.choice]).toEqual(["gone", null]);
  });

  it("doesn't offer to watch while Rig can't read this PC", async () => {
    const w = fakeWindow(null, { able: false });
    await start(w);
    await w.press();
    expect(w.at).toBe("gone");
  });

  it("says a running recording goes on too, and warns before quitting would pause it", async () => {
    const w = fakeWindow(null);
    await start(w, recording());
    await waitFor(() => expect(w.holds).toBe(true));
    await w.press();
    expect((await screen.findByRole("dialog", { name: TITLE })).textContent).toContain("Your recording goes on too.");
    fireEvent.click(screen.getByRole("button", { name: "Keep watching" }));
    await waitFor(() => expect(w.at).toBe("by the clock"));
    // Quit Rig on the icon brings the window back with the question.
    await act(async () => { await w.host.closing.keep.quit(); });
    expect(w.at).toBe("by the clock");
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Your recording will pause" })).getByRole("button", { name: "Close anyway" }));
    await waitFor(() => expect(w.at).toBe("gone"));
  });
});

describe("Closing Rig's window while it's at work", () => {
  it("asks before an answer or Rig using an app would stop, and nothing goes on behind the icon", async () => {
    const w = fakeWindow("watch"), client = new DemoClient();
    await start(w, client);
    await useApp();
    await w.press();
    const box = await screen.findByRole("dialog", { name: "Rig is waiting for your answer" });
    expect(w.at).toBe("open");
    fireEvent.click(within(box).getByRole("button", { name: "Stop and close" }));
    await waitFor(() => expect(w.at).toBe("by the clock"));
    expect(client.computer!.state()).toMatchObject({ prompts: [], driving: null });
    expect(screen.queryByRole("button", { name: "Stop answering" })).toBeNull();
    // With nothing going on, the next close asks nothing.
    w.at = "open";
    await w.press();
    expect(w.at).toBe("by the clock");
  }, 40_000);

  it("Keep Rig open leaves the answer going", async () => {
    const w = fakeWindow("watch"), client = new DemoClient();
    await start(w, client);
    await useApp();
    await w.press();
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Rig is waiting for your answer" })).getByRole("button", { name: "Keep Rig open" }));
    expect(w.at).toBe("open");
    expect(client.computer!.state().prompts).toHaveLength(1);
  }, 40_000);

  it("says in the first question that the answer stops, and stops it", async () => {
    const w = fakeWindow(null), client = new DemoClient();
    await start(w, client);
    await useApp();
    await w.press();
    const box = await screen.findByRole("dialog", { name: TITLE });
    expect(box.textContent).toContain("Rig stops what it's doing in Ask.");
    fireEvent.click(within(box).getByRole("button", { name: "Keep watching" }));
    await waitFor(() => expect(w.at).toBe("by the clock"));
    expect(client.computer!.state().prompts).toHaveLength(0);
  }, 40_000);

  it("lets a step Auto has started finish, and makes none of the ones after it", async () => {
    const store = new MemoryStore();
    await store.set(PERMISSIONS_KEY, { mode: "auto", grants: [] });
    const client = Object.assign(new DemoClient(), { computer: new ComputerGate({ helper: new DemoScreen(), store }) });
    const card = { ...demoProposal(demoNativeCards.find((c) => c.key === "gpu")!), by: "chat" as const };
    client.chat = async (_id, _history, tell) => { tell({ type: "proposal", proposal: { ...card, steps: [card.steps[0], card.steps[0]] } }); };
    let finish = () => {};
    const real = client.applyStep.bind(client);
    const apply = vi.spyOn(client, "applyStep").mockImplementationOnce(async (...a) => { await new Promise<void>((r) => { finish = r; }); return real(...a); });
    const w = fakeWindow("watch");
    await start(w, client);
    await act(async () => { location.hash = "chat"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const box = await screen.findByRole("textbox", { name: "Message" });
    fireEvent.change(box, { target: { value: "Low latency, please" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1), { timeout: 10_000 });
    await w.press();
    expect(w.at).toBe("by the clock");
    await act(async () => { finish(); await new Promise((r) => setTimeout(r, 300)); });
    expect(apply).toHaveBeenCalledTimes(1);
  }, 40_000);

  it("warns before Quit while a change is being made, and lets the window hide", async () => {
    const w = fakeWindow("watch"), pc = changing();
    await start(w, pc.client);
    // Quit Rig on the icon has to bring the window back for the question.
    await waitFor(() => expect(w.holds).toBe(true));
    await w.press();
    expect(w.at).toBe("by the clock");
    await act(async () => { await w.host.closing.keep.quit(); });
    expect(w.at).toBe("by the clock");
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Rig is still making a change" })).getByRole("button", { name: "Quit anyway" }));
    await waitFor(() => expect(w.at).toBe("gone"));
  });

  it("warns where closing quits too, and the warning goes once the change is made", async () => {
    const w = fakeWindow("quit"), pc = changing();
    await start(w, pc.client);
    await w.press();
    await screen.findByRole("dialog", { name: "Rig is still making a change" });
    expect(w.at).toBe("open");
    await pc.done();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await w.press();
    expect(w.at).toBe("gone");
  });

  it("warns after Quit in the first question too", async () => {
    const w = fakeWindow(null), pc = changing();
    await start(w, pc.client);
    await w.press();
    fireEvent.click(within(await screen.findByRole("dialog", { name: TITLE })).getByRole("button", { name: "Quit" }));
    await screen.findByRole("dialog", { name: "Rig is still making a change" });
    expect(w.at).toBe("open");
  });
});

describe("Someone signed in", () => {
  const SENDS = "sends readings to your account every half hour";
  it("is told in the question and in Settings that Rig goes on sending readings to their account", async () => {
    const w = fakeWindow(null);
    await start(w);
    await w.press();
    expect((await screen.findByRole("dialog", { name: TITLE })).textContent).toContain(SENDS);
    fireEvent.click(screen.getByRole("button", { name: "Keep watching" }));
    await act(async () => { location.hash = "settings/app"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    await screen.findByRole("switch", { name: "Keep watching when Rig is closed" });
    expect(screen.getByText(/Closing Rig leaves a small icon/).textContent).toContain(SENDS);
  });

  it("isn't told that when signed out", async () => {
    const w = fakeWindow(null), client = Object.assign(new DemoClient(), { account: async () => null });
    await start(w, client);
    await w.press();
    expect((await screen.findByRole("dialog", { name: TITLE })).textContent).not.toContain("account");
  });
});

describe("Settings > App", () => {
  async function settings(w: ReturnType<typeof fakeWindow>) {
    await start(w);
    await act(async () => { location.hash = "settings/app"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    return screen.findByRole("switch", { name: "Keep watching when Rig is closed" });
  }

  it("is off until the person says yes, and turning it on needs no question at the next close", async () => {
    const w = fakeWindow(null);
    const sw = await settings(w);
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByRole("button", { name: "Quit Rig" })).toBeNull();
    fireEvent.click(sw);
    await waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("true"));
    expect(w.choice).toBe("watch");
    await screen.findByText(/To watch after a restart too, turn on Start Rig with Windows/);
    fireEvent.click(sw);
    await waitFor(() => expect(w.choice).toBe("quit"));
  });

  it("can quit Rig for real while it's on, and says how starting with Windows looks then", async () => {
    const w = fakeWindow("watch", { starts: true });
    await settings(w);
    await screen.findByText(/Rig starts as its icon by the clock, with no window/);
    fireEvent.click(screen.getByRole("button", { name: "Quit Rig" }));
    await waitFor(() => expect(w.at).toBe("gone"));
  });

  it("says why Rig can't watch without its admin rights", async () => {
    await settings(fakeWindow("watch", { able: false }));
    await screen.findByText(/needs its admin rights to watch/);
  });

  it("isn't there on the website, which has no window to close", async () => {
    render(<RigApp client={new DemoClient()} host={{ autostart: { get: async () => false, set: async () => {} } }} />);
    await screen.findByText(/Things to look at/i);
    await act(async () => { location.hash = "settings/app"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    await screen.findByRole("switch", { name: /Start Rig with Windows/ });
    expect(screen.queryByRole("switch", { name: /Keep watching/ })).toBeNull();
  });
});
