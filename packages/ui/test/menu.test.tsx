// The menu a right click opens: what's in it, the keyboard, menus beside it, and how it leaves.
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { closeMenu, menuOn, Menus, RowMenu, tidy, type MenuEntry } from "../src/components/Menu";

afterEach(() => { cleanup(); closeMenu(); });
const draw = (items: () => MenuEntry[], inner?: () => MenuEntry[]) => render(<><div tabIndex={0} data-testid="row" {...menuOn("Chrome", items)}>Row {inner && <span data-testid="cell" {...menuOn("Memory", inner)}>1 GB</span>}<input aria-label="Find" /></div><RowMenu label="Chrome" items={items} /><Menus /></>);
const press = (id: string, button = 2) => fireEvent.contextMenu(screen.getByTestId(id), { button, clientX: 40, clientY: 50 });
const items = () => screen.getAllByRole("menuitem").map((i) => i.textContent);

describe("a right click", () => {
  it("opens what can be done there, runs what's picked and closes", () => {
    const end = vi.fn();
    draw(() => [{ label: "Details", run: () => {} }, "line", { label: "End it…", run: end, danger: true }]);
    press("row");
    expect(screen.getByRole("menu", { name: "Chrome" })).toBeTruthy();
    expect(items()).toEqual(["Details", "End it…"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "End it…" }));
    expect(end).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();
  });
  it("answers with the innermost thing's own, and leaves a text field to its own menu", () => {
    draw(() => [{ label: "Row" }], () => [{ label: "Cell" }]);
    press("cell");
    expect(items()).toEqual(["Cell"]);
    act(() => closeMenu());
    expect(fireEvent.contextMenu(screen.getByLabelText("Find"), { button: 2 })).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
  });
  it("keeps what can't be used now, says why, and doesn't run it", () => {
    const run = vi.fn();
    draw(() => [{ label: "End it", off: "Part of Windows", run }]);
    press("row");
    fireEvent.click(screen.getByRole("menuitem", { name: /End it/ }));
    expect(run).not.toHaveBeenCalled();
    expect(items()).toEqual(["End itPart of Windows"]);
  });
  it("works from the keyboard, with a menu beside an item, and gives the keyboard back", () => {
    const high = vi.fn();
    draw(() => [{ label: "Switch to" }, { label: "Priority", more: [{ label: "High", on: false, run: high }, { label: "Normal", on: true }] }]);
    const row = screen.getByTestId("row");
    row.focus();
    press("row", 0);
    expect(document.activeElement?.textContent).toBe("Switch to");
    const key = (k: string) => fireEvent.keyDown(document.activeElement!, { key: k });
    key("p");
    key("ArrowRight");
    expect(document.activeElement?.textContent).toBe("High");
    expect(screen.getByRole("menuitemradio", { name: "Normal" }).getAttribute("aria-checked")).toBe("true");
    key("ArrowLeft");
    expect(document.activeElement?.textContent).toBe("Priority");
    key("Escape");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(row);
    press("row", 0); key("p"); key("ArrowRight");
    fireEvent.click(document.activeElement!);
    expect(high).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();
  });
  it("is behind the row's button too, which closes it again, as a press elsewhere does", () => {
    draw(() => [{ label: "Details" }]);
    const more = screen.getByRole("button", { name: "More for Chrome" });
    fireEvent.click(more);
    expect(items()).toEqual(["Details"]);
    fireEvent.click(more);
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(more);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });
  it("draws no line at an end or beside another", () => {
    expect(tidy(["line", { label: "a" }, "line", null, "line", { label: "b" }, false, "line"])).toEqual([{ label: "a" }, "line", { label: "b" }]);
  });
});
