// One read from memory, drawn to time on the Tuning tab: what it says of each speed.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { firstData, OneRead, stepsOf, type ReadKind, type ReadRow } from "../src/pages/memory/OneRead";

const XMP: ReadRow = { label: "XMP 1, DDR4-3000", timings: { ddr: 4, mts: 3000, cl: 15, rcd: 17, rp: 17, ras: 35 } };
const JEDEC: ReadRow = { label: "Without XMP, DDR4-2133", timings: { ddr: 4, mts: 2133, cl: 15, rcd: 15, rp: 15, ras: 36 } };
const EXPO: ReadRow = { label: "EXPO 1, DDR5-6000", timings: { ddr: 5, mts: 6000, cl: 30, rcd: 38, rp: 38, ras: 96 } };

afterEach(cleanup);

describe("a read drawn to time", () => {
  it("adds up each step in nanoseconds, by which row was open", () => {
    const first = (r: ReadRow, k: ReadKind) => Number(firstData(r.timings, k).toFixed(1));
    expect([first(XMP, "miss"), first(XMP, "empty"), first(XMP, "hit")]).toEqual([32.7, 21.3, 10]);
    expect(first(JEDEC, "miss")).toBe(42.2);
    // DDR5 sends 16 beats, two a tick.
    expect(stepsOf(EXPO.timings, "hit").at(-1)).toMatchObject({ id: "data", ticks: 8 });
  });
  it("says each speed under the name it was given", () => {
    render(<OneRead rows={[XMP, JEDEC]} kind="miss" />);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("XMP 1, DDR4-3000: 32.7 ns to the first data. Close the old row 11.3 ns, Open the right row 11.3 ns, Find the column 10.0 ns. Without XMP, DDR4-2133: 42.2 ns to the first data. Close the old row 14.1 ns, Open the right row 14.1 ns, Find the column 14.1 ns.");
  });
});
