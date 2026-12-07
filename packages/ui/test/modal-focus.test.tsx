// A dialog hands focus back to the button that opened it, even when one of its own buttons took focus as it opened,
// and Tab goes round inside it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

afterEach(cleanup);
import { useModal } from "../src/components/modal";

function Sheet({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, true);
  return (
    <div role="dialog" aria-label="Review" ref={ref}>
      <button type="button" autoFocus onClick={onClose}>Cancel</button>
      <button type="button" onClick={onClose}>Apply</button>
    </div>
  );
}

function Page() {
  const [open, setOpen] = useState(false);
  return (
    <main>
      <button type="button">Something else</button>
      <button type="button" onClick={() => setOpen(true)}>Review</button>
      {open && <Sheet onClose={() => setOpen(false)} />}
    </main>
  );
}

describe("A dialog's focus", () => {
  it("goes back to the button that opened it when it closes", async () => {
    render(<Page />);
    const review = screen.getByRole("button", { name: "Review" });
    review.focus();
    fireEvent.click(review);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Cancel" })); await Promise.resolve(); });
    expect(document.activeElement).toBe(review);
  });

  it("goes round inside the dialog with Tab and Shift+Tab", () => {
    render(<Page />);
    const review = screen.getByRole("button", { name: "Review" });
    review.focus();
    fireEvent.click(review);
    const cancel = screen.getByRole("button", { name: "Cancel" });
    const apply = screen.getByRole("button", { name: "Apply" });
    apply.focus();
    fireEvent.keyDown(apply, { key: "Tab" });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(cancel, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(apply);
  });
});
