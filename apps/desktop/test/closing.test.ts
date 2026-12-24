// Closing Rig's window: behind its icon by the clock where the person chose that, otherwise closed as before.
import { beforeEach, describe, expect, it, vi } from "vitest";

const kv = new Map<string, unknown>();
const pc = { shown: true, open: true, iconFails: false, autostart: false, autostartWrites: 0 };
const heard: Record<string, (e: { payload: unknown }) => void> = {};
let press: (e: { preventDefault(): void }) => void;

vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({
  onCloseRequested: async (cb: typeof press) => { press = cb; return () => {}; },
  destroy: async () => { pc.open = false; },
}) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async (name: string, cb: (e: { payload: unknown }) => void) => { heard[name] = cb; return () => {}; } }));
vi.mock("@tauri-apps/api/core", () => ({ Channel: class {}, invoke: async (cmd: string, a: Record<string, unknown> = {}) => {
  if (cmd === "kv_get") return kv.get(a.key as string) ?? null;
  if (cmd === "kv_set") { kv.set(a.key as string, a.value); return; }
  if (cmd === "watch_tuck") { if (pc.iconFails) throw new Error("no taskbar"); pc.shown = false; return; }
  if (cmd === "plugin:autostart|is_enabled") return pc.autostart;
  if (cmd === "plugin:autostart|enable") { pc.autostart = true; pc.autostartWrites++; }
} }));
vi.mock("@tauri-apps/plugin-log", () => ({ info: async () => {}, warn: async () => {}, error: async () => {} }));
const updates = { checks: 0 };
vi.mock("@tauri-apps/plugin-updater", () => ({ check: async () => { updates.checks++; return null; } }));
const { closeGuard } = await import("../src/closing");
const { watchForUpdates } = await import("../src/update");

const settle = () => new Promise((r) => setTimeout(r, 0));
/** The X on the window. Tauri closes it itself unless the page stops that. */
async function x() { let stopped = false; press({ preventDefault: () => { stopped = true; } }); if (!stopped) pc.open = false; await settle(); }
function rig(o: { canWatch?: boolean } = {}) {
  const client = { canWatch: o.canWatch ?? true, reading: true, pauseReadings: vi.fn() };
  const hidden = vi.fn();
  return { client, hidden, closing: closeGuard(client, hidden) };
}

beforeEach(() => { kv.clear(); Object.assign(pc, { shown: true, open: true, iconFails: false, autostart: false, autostartWrites: 0 }); });

describe("closing Rig's window", () => {
  it("quits Rig as before until the person chose to keep watching", async () => {
    const { closing } = rig();
    await settle();
    expect(closing.keep!.get()).toBeNull();
    await x();
    expect(pc.open).toBe(false);
  });

  it("hides behind the icon once chosen, the next time Rig is opened too", async () => {
    const first = rig();
    await settle();
    await first.closing.keep!.set("watch");
    const { hidden } = rig();
    await settle();
    await x();
    expect(pc).toMatchObject({ open: true, shown: false });
    expect(hidden).toHaveBeenCalledOnce();
  });

  it("stays open when the screens have something to ask before it hides", async () => {
    kv.set("closing", "watch");
    const { closing } = rig();
    await settle();
    const off = closing.onRequest((why) => why === "hide");
    await x();
    expect(pc).toMatchObject({ open: true, shown: true });
    off();
    await x();
    expect(pc).toMatchObject({ open: true, shown: false });
  });

  it("looks for no update while the readings are paused, and once when they go on", async () => {
    vi.useFakeTimers();
    try {
      rig();
      watchForUpdates();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(updates.checks).toBe(1);
      heard["keep-watch-paused"]({ payload: true });
      await vi.advanceTimersByTimeAsync(24 * 60 * 60_000);
      expect(updates.checks).toBe(1);
      heard["keep-watch-paused"]({ payload: false });
      await vi.advanceTimersByTimeAsync(0);
      expect(updates.checks).toBe(2);
      // A short pause that missed no check asks for none.
      heard["keep-watch-paused"]({ payload: true });
      heard["keep-watch-paused"]({ payload: false });
      await vi.advanceTimersByTimeAsync(0);
      expect(updates.checks).toBe(2);
    } finally { vi.useRealTimers(); }
  });

  it("really closes while nothing is being watched, or when the icon can't go up", async () => {
    kv.set("closing", "watch");
    rig({ canWatch: false });
    await settle();
    await x();
    expect(pc.open).toBe(false);
    Object.assign(pc, { open: true, iconFails: true });
    rig();
    await settle();
    await x();
    expect(pc).toMatchObject({ open: false, shown: true });
  });

  it("pauses the readings from the icon, and quits from it after asking about a recording", async () => {
    const { client, closing } = rig();
    heard["keep-watch-paused"]({ payload: true });
    expect(client.pauseReadings).toHaveBeenCalledWith(true);
    const off = closing.onRequest((why) => why === "quit");
    heard["keep-watch-quit"]({ payload: null });
    await settle();
    expect(pc.open).toBe(true);
    off();
    heard["keep-watch-quit"]({ payload: null });
    await settle();
    expect(pc.open).toBe(false);
  });

  it("writes the start with Windows again so it goes to the icon, and never turns it on", async () => {
    const { closing } = rig();
    await settle();
    await closing.keep!.set("watch");
    expect(pc).toMatchObject({ autostart: false, autostartWrites: 0 });
    pc.autostart = true;
    await closing.keep!.set("watch");
    expect(pc.autostartWrites).toBe(1);
  });
});
