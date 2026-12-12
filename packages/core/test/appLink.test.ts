import { describe, expect, it } from "vitest";
import { appLink, manualLink, parseAppLink, stretchWords, type AppLink } from "../src";

describe("app links", () => {
  const each: AppLink[] = [
    { kind: "logs", from: 1_765_000_000_000, to: 1_765_000_900_000 },
    { kind: "logs", from: 1_765_000_000_000, to: 1_765_000_900_000, part: "fans", at: 1_765_000_450_000 },
    { kind: "recording", id: "demo-reset" },
    { kind: "recording", id: "bg-a-2026/12 #1" },
    { kind: "event", t: 1_765_000_123_000, source: "Microsoft-Windows-Kernel-Power", id: 41 },
    { kind: "event", t: 1_765_000_123_000, source: "Application Error & more", id: 1000 },
    { kind: "change", id: "c-42" },
    { kind: "part", part: "gpu" },
    { kind: "part", part: "motherboard", tab: "manual" },
  ];

  it.each(each.map((l) => [l.kind, l] as const))("round trips a %s link", (_, l) => {
    const url = appLink(l);
    expect(url.startsWith("rig:")).toBe(true);
    expect(parseAppLink(url)).toEqual(l);
  });

  it.each([
    undefined, "", "https://example.com", "rig:", "rig:logs", "rig:logs#from=5", "rig:logs#from=10&to=5", "rig:logs#from=1&to=2&part=../x",
    "rig:logs#from=1&to=2&at=-3", "rig:logs/x#from=1&to=2", "rig:recording/", "rig:change/", "rig:event#t=1&id=2", "rig:event#t=x&source=a&id=2",
    "rig:part/", "rig:part/gpu#tab=<b>", "rig:somewhere/else", "javascript:alert(1)", manualLink("asrock", 4), `rig:change/${"x".repeat(300)}`,
  ])("rejects %s", (url) => {
    expect(parseAppLink(url)).toBeNull();
  });

  it("names a stretch on the clock", () => {
    const at = (h: number, m: number) => new Date(2026, 11, 11, h, m).getTime();
    expect(stretchWords(at(21, 40), at(21, 55))).toBe("9:40 to 9:55 PM");
    expect(stretchWords(at(11, 50), at(12, 10))).toBe("11:50 AM to 12:10 PM");
    expect(stretchWords(Date.UTC(2026, 11, 12, 2, 40), Date.UTC(2026, 11, 12, 2, 55), "America/New_York")).toBe("9:40 to 9:55 PM");
  });
});
