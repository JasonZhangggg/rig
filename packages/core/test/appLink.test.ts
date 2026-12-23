import { describe, expect, it } from "vitest";
import { appLink, manualLink, parseAppLink, placeMentions, stretchWords, type AppLink } from "../src";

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
    { kind: "page", page: "devices" },
    { kind: "page", page: "settings", sub: "ai" },
    { kind: "open", what: "netCheck" },
  ];

  it.each(each.map((l) => [l.kind, l] as const))("round trips a %s link", (_, l) => {
    const url = appLink(l);
    expect(url.startsWith("rig:")).toBe(true);
    expect(parseAppLink(url)).toEqual(l);
  });

  it.each([
    undefined, "", "https://example.com", "rig:", "rig:logs", "rig:logs#from=5", "rig:logs#from=10&to=5", "rig:logs#from=1&to=2&part=../x",
    "rig:logs#from=1&to=2&at=-3", "rig:logs/x#from=1&to=2", "rig:recording/", "rig:change/", "rig:event#t=1&id=2", "rig:event#t=x&source=a&id=2",
    "rig:part/", "rig:part/gpu#tab=<b>", "rig:somewhere/else", "rig:page/signin", "rig:page/chat", "rig:page/", "rig:page/devices#sub=../x", "rig:open/format", "rig:open/netCheck#x=1", "javascript:alert(1)", manualLink("asrock", 4), `rig:change/${"x".repeat(300)}`,
  ])("rejects %s", (url) => {
    expect(parseAppLink(url)).toBeNull();
  });

  it("finds Rig's own places named in an answer, and leaves Windows' alone", () => {
    const at = (t: string) => placeMentions(t).map((m) => [m.text, appLink(m.link)]);
    expect(at("Roll it back on the Devices tab, or run the connection check.")).toEqual([["Devices tab", "rig:page/devices"], ["connection check", "rig:open/netCheck"]]);
    expect(at("Open Settings, then System. Your devices are listed there.")).toEqual([]);
  });

  it("names a stretch on the clock", () => {
    const at = (h: number, m: number) => new Date(2026, 11, 11, h, m).getTime();
    expect(stretchWords(at(21, 40), at(21, 55))).toBe("9:40 to 9:55 PM");
    expect(stretchWords(at(11, 50), at(12, 10))).toBe("11:50 AM to 12:10 PM");
    expect(stretchWords(Date.UTC(2026, 11, 12, 2, 40), Date.UTC(2026, 11, 12, 2, 55), "America/New_York")).toBe("9:40 to 9:55 PM");
  });

  it("says the day of a stretch that isn't today, on the person's clock", () => {
    const at = (d: number, h: number, m: number) => new Date(2026, 11, d, h, m).getTime();
    const now = at(12, 10, 0);
    expect(stretchWords(at(12, 9, 40), at(12, 9, 55), undefined, now)).toBe("9:40 to 9:55 AM");
    expect(stretchWords(at(11, 21, 40), at(11, 21, 55), undefined, now)).toBe("9:40 to 9:55 PM yesterday");
    expect(stretchWords(at(3, 21, 40), at(3, 21, 55), undefined, now)).toBe("9:40 to 9:55 PM on Dec 3");
    expect(stretchWords(at(9, 23, 50), at(10, 0, 10), undefined, now)).toBe("11:50 PM on Dec 9 to 12:10 AM on Dec 10");
    expect(stretchWords(at(11, 23, 50), at(12, 0, 10), undefined, now)).toBe("11:50 PM yesterday to 12:10 AM today");
    // 2:40 UTC on Dec 12 is still Dec 11 in New York.
    expect(stretchWords(Date.UTC(2026, 11, 12, 2, 40), Date.UTC(2026, 11, 12, 2, 55), "America/New_York", Date.UTC(2026, 11, 12, 15))).toBe("9:40 to 9:55 PM yesterday");
  });
});
