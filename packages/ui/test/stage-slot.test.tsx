// Customize turns Home's 3D view off for the pointer while tiles move. That used to park the view off the page and bring
// it straight back, which framed it again and started the slow sway over from wherever it had got to, so the PC could
// sway past the room it was fitted in. Now the view stays put and its sway holds still until Customize is done.
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as [string, unknown][]);
vi.mock("../src/scene", () => ({
  createScene: () => new Proxy({}, { get: (_t, key) => (v: unknown) => { calls.push([String(key), v]); } }),
}));

const { StageSlot, getStage } = await import("../src/components/Stage");
afterEach(cleanup);

it("holds the sway still while the view can't be handled, without moving the view off the page", async () => {
  const { rerender, container } = render(<StageSlot id="hero-stage" zoom={false} spin interactive />);
  const slot = container.querySelector("#hero-stage")!;
  const stage = getStage().el;
  // The view's code arrives after the page.
  await act(() => getStage().ready);
  expect(stage.parentElement).toBe(slot);
  let moved = 0;
  const watch = new MutationObserver((m) => { moved += m.length; });
  watch.observe(slot, { childList: true });
  calls.length = 0;
  rerender(<StageSlot id="hero-stage" zoom={false} spin interactive={false} />);
  rerender(<StageSlot id="hero-stage" zoom={false} spin interactive />);
  moved += watch.takeRecords().length;
  watch.disconnect();
  expect(moved).toBe(0);
  expect(stage.parentElement).toBe(slot);
  expect(calls.filter(([k]) => k === "setSpin").map(([, v]) => v)).toEqual([false, true]);
});
