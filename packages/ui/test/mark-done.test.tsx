// Things to look at: a finding can be marked done. It goes from the list, its pin and the counts, Undo brings it back,
// and it stays away after a reload while it's still found.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { DemoClient } from "@rig/core/demo";
import { markDone, settleDone, useDone } from "../src/pages/overview/done";
import { animating } from "./toast-leaving";

vi.mock("../src/scene", () => ({ createScene: () => new Proxy({}, { get: () => () => {} }) }));
vi.mock("../src/styles/index.css", () => ({}));

const { RigApp } = await import("../src/App");

const todo = async () => within((await screen.findByText("Things to look at")).closest("section")!);
const titles = async () => (await todo()).getAllByRole("button").filter((b) => b.classList.contains("f-todo-row")).map((b) => b.querySelector("b")!.textContent);
const homeCount = () => screen.getByRole("navigation", { name: "Main" }).querySelector(".fp-count")?.textContent;

describe("Marking a finding done", () => {
  beforeEach(() => { location.hash = ""; localStorage.clear(); window.scrollTo = () => {}; });
  let motion: ReturnType<typeof animating> | undefined;
  afterEach(() => { cleanup(); motion?.stop(); motion = undefined; });

  it("takes it off the list and the sidebar's count, and Undo puts it back", async () => {
    render(<RigApp client={new DemoClient()} />);
    const list = await todo();
    const before = await titles();
    const count = Number(homeCount());
    const title = "Graphics card runs hotter than it used to";
    expect(before).toContain(title);
    fireEvent.click(list.getByRole("button", { name: `Mark done: ${title}` }));
    expect(await titles()).not.toContain(title);
    expect(Number(homeCount() ?? 0)).toBe(count - 1);
    expect(screen.getByText(`Marked done: ${title}`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await titles()).toEqual(before);
    expect(Number(homeCount())).toBe(count);
  });

  // Undo brought the row back, but its toast stayed on screen for good, still offering an Undo that did nothing.
  it("lets the toast go once Undo is pressed, though the pointer was on it", async () => {
    motion = animating();
    render(<RigApp client={new DemoClient()} />);
    const title = "8 apps start with Windows";
    fireEvent.click((await todo()).getByRole("button", { name: `Mark done: ${title}` }));
    const card = screen.getByText(`Marked done: ${title}`).closest<HTMLElement>(".toast")!;
    fireEvent.pointerEnter(card);
    const undo = within(card).getByRole("button", { name: "Undo" });
    act(() => undo.focus());
    await act(async () => { fireEvent.click(undo); await Promise.resolve(); });
    await motion.end();
    expect(await titles()).toContain(title);
    expect(screen.queryByText(`Marked done: ${title}`)).toBeNull();
    expect(screen.queryAllByRole("button", { name: "Undo" })).toHaveLength(0);
    expect(document.querySelectorAll(".toast")).toHaveLength(0);
  });

  // Asking marked it done at once, so Home said "Nothing needs a look" while the answer was still coming in.
  it("stays on the list after you ask Rig about it, until you mark it done", async () => {
    render(<RigApp client={new DemoClient()} />);
    const title = "Graphics card runs hotter than it used to";
    const row = (await todo()).getAllByRole("button").find((b) => b.classList.contains("f-todo-row") && b.textContent!.includes(title))!;
    expect(row.textContent).toContain("See what to do");
    const count = Number(homeCount());
    fireEvent.click(row);
    fireEvent.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Ask Rig about it" }));
    await screen.findByRole("complementary", { name: "Ask" });
    expect(screen.queryByText(`Marked done: ${title}`)).toBeNull();
    expect(await titles()).toContain(title);
    expect(Number(homeCount())).toBe(count);
    expect(document.querySelector(".f-head")!.textContent).toMatch(/One more thing needs a look\./);
  });

  it("stays done after Rig opens again", async () => {
    const title = "Graphics card runs hotter than it used to";
    const first = render(<RigApp client={new DemoClient()} />);
    fireEvent.click((await todo()).getByRole("button", { name: `Mark done: ${title}` }));
    first.unmount();
    render(<RigApp client={new DemoClient()} />);
    const list = await todo();
    expect(list.getByText("8 apps start with Windows")).toBeTruthy();
    expect(list.queryByText(title)).toBeNull();
  });

  it("comes back once it has cleared for a day and is found again", () => {
    const day = 24 * 60 * 60 * 1000, t = Date.UTC(2026, 11, 1);
    const { result } = renderHook(() => useDone("pc"));
    act(() => markDone("pc", "gpu-hot", t));
    act(() => settleDone("pc", [], t + day / 2));
    expect("gpu-hot" in result.current).toBe(true);
    act(() => settleDone("pc", [], t + day + 1));
    expect("gpu-hot" in result.current).toBe(false);
  });

  it("stays done while it's still found, however long", () => {
    const day = 24 * 60 * 60 * 1000, t = Date.UTC(2026, 11, 1);
    const { result } = renderHook(() => useDone("pc"));
    act(() => markDone("pc", "gpu-hot", t));
    for (let d = 1; d <= 5; d++) act(() => settleDone("pc", ["gpu-hot"], t + d * day));
    act(() => settleDone("pc", [], t + 5.5 * day));
    expect("gpu-hot" in result.current).toBe(true);
  });
});
