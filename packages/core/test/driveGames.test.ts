import { describe, expect, it } from "vitest";
import { gameTitle, moveOne, type DriveMap } from "../src";
import { DemoClient } from "../src/demo";

const drive = (over: Partial<DriveMap> & { games?: [string, number][] }): DriveMap => {
  const { games, ...rest } = over;
  return {
    model: "Samsung SSD 990 PRO 2TB", media: "nvme", sizeGb: 2000, volumes: ["C: Windows"], system: true, freeGb: 726,
    fills: [
      ...(games ? [{ kind: "games" as const, label: "Games", gb: games.reduce((n, [, g]) => n + g, 0), top: games.map(([name, gb]) => ({ name, gb })) }] : [{ kind: "files" as const, label: "Your files", gb: 300 }]),
      { kind: "free", label: "Free", gb: rest.freeGb ?? 726 },
    ],
    health: { sev: "ok", text: "Healthy" }, unknown: [],
    ...rest,
  };
};

const c = drive({ games: [["Baldur's Gate 3", 148], ["Counter-Strike 2", 61], ["Rocket League", 27]] });
const d = drive({ model: "ST4000DM004", media: "hdd", volumes: ["D: Games"], system: false, freeGb: 1914, games: [["Call of Duty", 238], ["Cyberpunk 2077", 78]] });

describe("games on each drive", () => {
  it("skips launcher leftovers and copes with folders that don't name their game", () => {
    expect(gameTitle("Steam library extras")).toBeUndefined();
    expect(gameTitle("Riot Games")).toBeUndefined();
    expect(gameTitle("Microsoft.624F8B84B80_8wekyb3d8bbwe")).toBeNull();
    expect(gameTitle("Forza Horizon 5 (D:)")).toBe("Forza Horizon 5");
    // The nameless one isn't offered to move.
    const odd = drive({ freeGb: 100, games: [["Steam library extras", 300], ["Microsoft.624F8B84B80_8wekyb3d8bbwe", 120], ["Hades", 15]] });
    expect(moveOne(odd, [odd, d])).toMatchObject({ game: { name: "Hades", gb: 15 } });
  });

  it("offers the biggest game that fits on the roomier drive", () => {
    expect(moveOne(c, [c, d])).toEqual({ game: { name: "Baldur's Gate 3", gb: 148 }, to: "D:", speed: "slower" });
    // Nowhere roomier for D:.
    expect(moveOne(d, [c, d])).toBeNull();
    // Only what fits there.
    const tight = { ...d, freeGb: 1000 };
    const cBig = drive({ freeGb: 300, games: [["Call of Duty", 1100], ["Starfield", 140]] });
    expect(moveOne(cBig, [cBig, tight])).toMatchObject({ game: { name: "Starfield", gb: 140 }, to: "D:" });
    // A single drive has nowhere to move to, and a drive without its free space has nothing to compare.
    expect(moveOne(c, [c])).toBeNull();
    expect(moveOne({ ...c, freeGb: undefined }, [c, d])).toBeNull();
  });

  it("offers the demo PC's biggest game on C: a move to D:", async () => {
    const drives = (await new DemoClient().machines()).find((m) => m.drives?.length === 2)!.drives!;
    expect(moveOne(drives[0], drives)).toMatchObject({ game: { name: "Baldur's Gate 3" }, to: "D:", speed: "slower" });
  });
});
