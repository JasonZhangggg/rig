import { describe, expect, it } from "vitest";
import { biosMonths, biosSpot, resolveBuild } from "../src";

const tomahawk = resolveBuild({ board: { manufacturer: "MSI", product: "MAG B650 TOMAHAWK WIFI" } }).board;
const typical = resolveBuild({ board: { manufacturer: "Some Maker", product: "X999 BOARD" } }).board;
const now = new Date(2026, 11, 12);

describe("the BIOS tab's spot on the board", () => {
  it("reads the BIOS date as Windows gives it, with or without the day", () => {
    expect(biosMonths("Mar 2026", now)).toBe(9);
    expect(biosMonths("Mar 4, 2024", now)).toBe(33);
    expect(biosMonths("", now)).toBeUndefined();
    expect(biosMonths("2026-03-04", now)).toBeUndefined();
  });

  it("says nothing about a BIOS under a year old", () => {
    expect(biosSpot(tomahawk, "Mar 2026", now).age).toBeUndefined();
  });

  it("says a newer BIOS is likely out once it's a year old or more", () => {
    expect(biosSpot(tomahawk, "Dec 2025", now).age).toBe("It's from December 2025, over a year ago. Board makers keep adding fixes and support for newer processors, so a newer one is likely out.");
    expect(biosSpot(tomahawk, "Mar 4, 2023", now).age).toMatch(/^It's from March 2023, over 3 years ago\./);
  });

  it("knows where the Tomahawk's Flash BIOS button is and how to reset its settings, without guessing JBAT1's place", () => {
    const s = biosSpot(tomahawk, "Mar 2026", now);
    expect(s.flash).toMatchObject({ name: "Flash BIOS button", item: "io" });
    expect(tomahawk.items.some((i) => i.id === s.flash!.item)).toBe(true);
    expect(s.clear).toMatchObject({ name: "JBAT1", kind: "jumper" });
    expect(s.clear!.item).toBeUndefined();
  });

  it("has no controls for a board Rig has no record of", () => {
    expect(biosSpot(typical, "Dec 2020", now)).toEqual({ age: expect.stringMatching(/^It's from December 2020, over 6 years ago/) });
  });
});
