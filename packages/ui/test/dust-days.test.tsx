import { describe, expect, it } from "vitest";
import { daysSince } from "../src/pages/shared";

describe("days since the last dust clean", () => {
  // The part page said "Cleaned today" the morning after while the recording page said "yesterday".
  it("counts calendar days, as the rest of the app does", () => {
    const now = new Date(2026, 11, 18, 8, 0).getTime();
    expect(daysSince(new Date(2026, 11, 17, 22, 0).toISOString(), now)).toBe(1);
    expect(daysSince(new Date(2026, 11, 18, 7, 0).toISOString(), now)).toBe(0);
    expect(daysSince(new Date(2026, 8, 19, 23, 0).toISOString(), now)).toBe(90);
    expect(daysSince(undefined, now)).toBeNull();
  });
});
