import { describe, expect, it, vi } from "vitest";

// The demo PC does different things by hour, so every test sees Thursday morning whatever the real time is.
describe("the tests' clock", () => {
  it("can be set and let go of by one test", () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 10, 26, 22, 0));
    expect(new Date().getHours()).toBe(22);
    vi.useRealTimers();
  });

  it("is Thursday morning again for the next test", () => {
    const now = new Date();
    expect(now.getDay()).toBe(4);
    expect(now.getHours()).toBe(10);
  });
});
