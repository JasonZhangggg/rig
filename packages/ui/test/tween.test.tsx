// A settled figure, like Home's health score, counts up once when it first shows and never for live readings.
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useTween } from "../src/components/common";

describe("a settled figure", () => {
  afterEach(() => cleanup());

  function Score({ value }: { value: number | null }) {
    return <b>{useTween(value) ?? "Soon"}</b>;
  }

  it("counts up to its value the first time it shows, then jumps to a new one", async () => {
    const { rerender, container } = render(<Score value={null} />);
    expect(container.textContent).toBe("Soon");
    rerender(<Score value={96} />);
    expect(container.textContent).toBe("0");
    await waitFor(() => expect(container.textContent).toBe("96"));
    rerender(<Score value={88} />);
    await act(async () => {});
    expect(container.textContent).toBe("88");
  });

  it("shows its value at once with reduced motion", async () => {
    document.documentElement.dataset.motion = "reduce";
    try {
      const { container } = render(<Score value={53} />);
      expect(container.textContent).toBe("53");
    } finally {
      delete document.documentElement.dataset.motion;
    }
  });
});
