import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { computed } from "./cascade";
import { DetailSheet, openDetail, useDetail } from "../src/components/DetailSheet";

afterEach(cleanup);

function Page({ busy }: { busy?: boolean }) {
  const [open, setOpen] = useDetail("safety");
  return (
    <main id="main">
      <button onClick={() => setOpen("updates")}>Windows updates</button>
      {open === "updates" && <DetailSheet title="Windows updates" line="Up to date" busy={busy} onClose={() => setOpen(null)}><button>Check again</button></DetailSheet>}
    </main>
  );
}
const sheet = () => screen.queryByRole("dialog", { name: "Windows updates" });

it("opens from its row, keeps the page behind out of reach, and gives the keyboard back when it closes", () => {
  render(<Page />);
  const row = screen.getByRole("button", { name: "Windows updates" });
  row.focus(); fireEvent.click(row);
  expect(sheet()).toBeTruthy();
  expect(document.activeElement?.textContent).toBe("Windows updates");
  expect(document.activeElement?.tagName).toBe("H2");
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(sheet()).toBeNull();
  expect(document.activeElement).toBe(row);
});

it("shuts on a press on the dimmed page, not on one inside it", () => {
  render(<Page />);
  fireEvent.click(screen.getByRole("button", { name: "Windows updates" }));
  fireEvent.mouseDown(screen.getByRole("button", { name: "Check again" }));
  expect(sheet()).toBeTruthy();
  fireEvent.mouseDown(document.querySelector(".detail-scrim")!);
  expect(sheet()).toBeNull();
});

it("opens for a link from another page, before or after its own page is drawn", () => {
  openDetail("safety", "updates");
  const { unmount } = render(<Page />);
  expect(sheet()).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(sheet()).toBeNull();
  act(() => openDetail("safety", "updates"));
  expect(sheet()).toBeTruthy();
  unmount();
});

it("stays while a change runs in it", () => {
  openDetail("safety", "updates");
  render(<Page busy />);
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  fireEvent.mouseDown(document.querySelector(".detail-scrim")!);
  expect(sheet()).toBeTruthy();
});

// It was a panel down the window's right side.
it("stands in the center of the window, no taller than most of it, with its title and buttons in view as its middle scrolls", () => {
  render(<DetailSheet title="Ports" actions={<button>Copy</button>} onClose={() => {}}><p>One</p></DetailSheet>);
  const card = document.querySelector(".detail")!, scrim = document.querySelector(".detail-scrim")!, wide = { width: 1280 };
  expect(computed(scrim, "place-items", wide)).toBe("center");
  expect(computed(card, "width", wide)).toMatch(/640px/);
  expect(computed(card, "max-height", wide)).toMatch(/82dvh/);
  expect(computed(card, "border-radius", wide)).toBe("var(--r-dialog)");
  expect(computed(card.querySelector(".detail-body")!, "overflow-y", wide)).toBe("auto");
  for (const part of [".detail-head", ".detail-foot"]) expect(computed(card.querySelector(part)!, "overflow-y", wide)).toBeUndefined();
  expect(computed(card, "animation", { ...wide, reduce: true })).toBeUndefined();
  expect(computed(card, "animation", wide)).toMatch(/detail-in/);
  // On a phone it stays a sheet from the bottom, the window's width.
  expect(computed(scrim, "place-items", { width: 390 })).toBe("end stretch");
  expect(computed(card, "width", { width: 390 })).toBe("100%");
});

it("is wider for a table of many columns", () => {
  render(<DetailSheet wide title="Devices" onClose={() => {}}><p>One</p></DetailSheet>);
  expect(computed(document.querySelector(".detail")!, "width", { width: 1280 })).toMatch(/880px/);
});
