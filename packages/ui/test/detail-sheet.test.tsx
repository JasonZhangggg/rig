import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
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
