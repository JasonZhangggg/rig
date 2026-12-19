// The words printed on a board's chipset heatsink in 3D: only the line Rig knows that board prints, never another
// maker's. "MAG SERIES" is MSI's line, so an ASUS or Gigabyte board, or a typical board, shows none.
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/styles/index.css", () => ({}));
const { chipsetWords } = await import("../src/board3d");

describe("the chipset heatsink's words", () => {
  it("prints MSI's line only on the MSI board it belongs to", () => {
    expect(chipsetWords("MSI MAG B650 TOMAHAWK WIFI")).toEqual({ name: "TOMAHAWK", line: "MAG SERIES" });
  });

  it("prints nothing of MSI's on other makers' boards or a typical board", () => {
    for (const model of ["ASUS ROG STRIX B650-A GAMING WIFI", "Gigabyte B650 AORUS ELITE AX", "Motherboard"]) {
      const words = chipsetWords(model);
      expect(`${words.name} ${words.line}`).not.toMatch(/MAG|WIFI|AX\b|Motherboard/);
    }
  });
});
