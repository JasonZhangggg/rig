import { describe, expect, it, vi } from "vitest";

const on: { focus?: (e: { payload: boolean }) => void } = {};
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({
  isMinimized: async () => false, isVisible: async () => true, onResized: async () => () => {},
  onFocusChanged: async (cb: (e: { payload: boolean }) => void) => { on.focus = cb; return () => {}; },
}) }));
const { quietWhenHidden } = await import("../src/quiet");

describe("Rig's window coming to the front", () => {
  it("asks for what changed outside Rig, and leaving it doesn't", () => {
    const client = { setQuiet: vi.fn(), cameToFront: vi.fn(async () => {}) };
    quietWhenHidden(client as never);
    on.focus!({ payload: false });
    expect(client.cameToFront).not.toHaveBeenCalled();
    on.focus!({ payload: true });
    expect(client.cameToFront).toHaveBeenCalledOnce();
  });
});
