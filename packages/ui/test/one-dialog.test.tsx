// One dialog at a time: a second one takes the first one's place, with a way back to it, and never stands on top.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { DetailSheet } from "../src/components/DetailSheet";

afterEach(cleanup);

function Page() {
  const [open, setOpen] = useState(0);
  return (
    <main>
      <button type="button" onClick={() => setOpen(1)}>Open</button>
      {open > 0 && <DetailSheet title="First" onClose={() => setOpen(0)}><button type="button" onClick={() => setOpen(2)}>More</button></DetailSheet>}
      {open > 1 && <DetailSheet title="Second" onClose={() => setOpen(1)}><p>Its words</p></DetailSheet>}
    </main>
  );
}
const showing = () => [...document.querySelectorAll<HTMLElement>("[role=dialog]")].filter((d) => !d.closest("[data-behind]")).map((d) => d.querySelector("h2")!.textContent);

it("shows the second in the first one's place, and Back to the first", async () => {
  render(<Page />);
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  expect(showing()).toEqual(["First"]);
  screen.getByRole("button", { name: "More" }).focus();
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  expect(showing()).toEqual(["Second"]);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Back" })); await Promise.resolve(); });
  expect(showing()).toEqual(["First"]);
  expect(document.activeElement?.textContent).toBe("More");
  expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
});
