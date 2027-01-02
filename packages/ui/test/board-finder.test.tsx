import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { layoutFromReading, spotsIn, type BoardShape, type LayoutReading } from "@rig/core";
import { BoardFinder, spotAt } from "../src/manuals/BoardFinder";
import msi from "../../core/test/fixtures/layout-msi-pro-b650-a.json";

// jsdom has no PointerEvent, so a pointer would carry no place; a mouse event stands in.
if (!("PointerEvent" in window)) Object.assign(window, { PointerEvent: MouseEvent });
afterEach(cleanup);

// A real board, its layout read from page 27 of its manual.
const reading = msi as LayoutReading;
const board: BoardShape = { ...layoutFromReading({ maker: "MSI", model: "PRO B650-A WIFI", page: 27, reading }), source: "detected" };
const groups = spotsIn(reading.items.map((i) => i[0]).join(" "), board.items);
const of = (code: string) => groups.flatMap((g) => g.spots).find((s) => s.code === code)!;

function open() {
  const onPick = vi.fn();
  render(<BoardFinder groups={groups} board={board} onPick={onPick} />);
  const button = screen.getByRole("button", { name: "Show on your board" });
  button.focus();
  fireEvent.click(button);
  return { onPick, button, box: screen.getByRole("combobox", { name: "Find a connector" }) };
}
const lit = () => screen.getByRole("option", { selected: true }).textContent;
/** What's blue on the board drawn beside the list. */
const onBoard = () => [...document.querySelectorAll("[data-look=pick]")].map((g) => g.getAttribute("data-item"));

describe("finding a connector on your board", () => {
  it("keeps the codes behind one button, and lists them by what they're for", () => {
    open();
    expect(screen.getAllByRole("group").map((g) => g.getAttribute("aria-label"))).toEqual(["Power", "Fans", "Case buttons and lights", "USB", "Storage", "Memory", "Expansion slots", "Sound", "Lighting", "Other"]);
    expect(within(screen.getByRole("group", { name: "Case buttons and lights" })).getAllByRole("option").map((o) => o.textContent)).toEqual(["Front panel headerJFP1", "Speaker headerJFP2"]);
    // Rig doesn't know what this one is for, so it says only what's printed.
    expect(screen.getByRole("option", { name: "JDASH1" })).toBeTruthy();
  });

  it("is worked from the keyboard alone", () => {
    const { onPick, box, button } = open();
    expect(document.activeElement).toBe(box);
    fireEvent.change(box, { target: { value: "case fan" } });
    expect(lit()).toBe("Case fan 1SYS_FAN1");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(lit()).toBe("Case fan 2SYS_FAN2");
    expect(onBoard()).toEqual(["fan-sys-fan2"]);
    expect(box.getAttribute("aria-activedescendant")).toBe(screen.getByRole("option", { selected: true }).id);
    fireEvent.keyDown(box, { key: "ArrowUp" });
    fireEvent.keyDown(box, { key: "ArrowUp" });
    expect(lit()).toBe("Case fan 6SYS_FAN6");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onPick).toHaveBeenCalledWith("fan-sys-fan6");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("lights a row's place on the board as the pointer passes it", () => {
    const { onPick } = open();
    fireEvent.pointerMove(screen.getByRole("option", { name: "Front audio header JAUD1" }));
    expect(onBoard()).toEqual(["audio-jaud1"]);
    expect(onPick).not.toHaveBeenCalled();
  });

  it("picks the connector pressed on the board", () => {
    const { onPick } = open();
    const plan = document.querySelector<HTMLElement>(".mv-plan-board")!;
    plan.getBoundingClientRect = () => ({ left: 0, top: 0, width: 244, height: 305, right: 244, bottom: 305, x: 0, y: 0, toJSON: () => ({}) });
    const { u, v, w, h } = of("JFP1").item;
    fireEvent.pointerMove(plan, { clientX: u + w / 2, clientY: v + h / 2 });
    expect(lit()).toBe("Front panel headerJFP1");
    fireEvent.click(plan, { clientX: u + w / 2, clientY: v + h / 2 });
    expect(onPick).toHaveBeenCalledWith(of("JFP1").item.id);
  });

  it("keeps Tab going round the box and Close, past the rows the arrows move through", () => {
    const { box } = open();
    fireEvent.keyDown(box, { key: "Tab" });
    const close = screen.getByRole("button", { name: "Close" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(box);
  });

  it("says so when nothing matches, and Enter does nothing", () => {
    const { onPick, box } = open();
    fireEvent.change(box, { target: { value: "floppy" } });
    expect(screen.getByText("Nothing in this list matches “floppy”.")).toBeTruthy();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe("the connector under a press on the board", () => {
  const spots = groups.flatMap((g) => g.spots);
  it("forgives a near miss, takes the nearest, and is nothing out on the bare board", () => {
    const { u, v, w, h } = of("CPU_FAN1").item;
    expect(spotAt(spots, [u + w / 2, v + h + 4])?.code).toBe("CPU_FAN1");
    expect(spotAt([of("CPU_FAN1")], [u + w / 2, v + h + 30])).toBeUndefined();
  });
});
