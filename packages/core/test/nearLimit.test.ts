// "Near its limit", "ran hot" and "above usual" mean one thing wherever Rig says them, and a healthy PC hears none of them.
import { describe, expect, it } from "vitest";
import {
  againstUsual, cardLive, drivesNow, findings, gameLibrary, gpuLimit, gpuLimitKnown, heatTrend, insightContext, partByPart, partState, summarise, weekEvenings, weekTemps,
  type DriveMap, type HistoryPoint, type PC, type Reading, type Snapshot,
} from "../src";
import { fixtures } from "../src/demo";

const NOW = Date.UTC(2026, 10, 26, 21);
const nvidia = (name: string) => [gpuLimit("nvidia", `NVIDIA GeForce ${name}`), gpuLimitKnown("nvidia", `NVIDIA GeForce ${name}`)];

/** A desktop whose graphics card is this one, at this temperature under load. */
function desk(name: string, temp: number, vendor: "nvidia" | "amd" = "nvidia") {
  const inv = structuredClone(fixtures.atlas.inv);
  Object.assign(inv.gpus.find((g) => !g.integrated)!, { name, vendor });
  inv.gpus = inv.gpus.filter((g) => !g.integrated);
  const s = (type: "temperature" | "load", value: number) => ({ id: `/gpu/0/${type}/0`, hw: "gpu" as const, hwName: name, type, name: "GPU Core", value, min: null, max: null });
  return { inv, snap: { at: NOW, elevated: true, game: null, sensors: [s("temperature", temp), s("load", 98)] } as Snapshot, facts: null, now: NOW };
}
const heat = (i: ReturnType<typeof desk>) => findings(i).filter((f) => f.category === "Temperatures").map((f) => f.title);

describe("an older NVIDIA card's limit", () => {
  it("is NVIDIA's own published maximum where its pages give one", () => {
    expect(nvidia("GTX 1080")).toEqual([94, true]);
    expect(nvidia("GTX 1080 Ti")).toEqual([91, true]);
    expect(nvidia("GTX 1060 6GB")).toEqual([94, true]);
    expect(nvidia("GTX 1050 Ti")).toEqual([97, true]);
    expect(nvidia("GTX 1660 SUPER")).toEqual([93, true]);
    expect(nvidia("RTX 2070")).toEqual([89, true]);
    expect(nvidia("RTX 2080 SUPER")).toEqual([89, true]);
  });

  it("stays a guess where NVIDIA gives none, or gives a range", () => {
    expect(nvidia("GTX 1650")).toEqual([88, false]);
    expect(nvidia("GTX 970")).toEqual([88, false]);
    expect(nvidia("GTX 1070 with Max-Q Design")).toEqual([88, false]);
    // A laptop's chip can carry the desktop card's exact name.
    expect(gpuLimitKnown("nvidia", "NVIDIA GeForce GTX 1060", "laptop")).toBe(false);
  });
});

describe("a card at the temperature it was built to hold", () => {
  it("gets no warning: a GTX 1080 at 84°C, or one whose limit Rig guesses", () => {
    expect(heat(desk("NVIDIA GeForce GTX 1080", 84))).toEqual([]);
    expect(heat(desk("NVIDIA GeForce GTX 970", 86))).toEqual([]);
    expect(heat(desk("AMD Radeon RX 6800", 97, "amd"))).toEqual([]);
  });

  it("is near its limit within 6° of the maker's own figure", () => {
    expect(heat(desk("NVIDIA GeForce GTX 1080", 87))).toEqual([]);
    expect(heat(desk("NVIDIA GeForce GTX 1080", 88))).toEqual(["Graphics card is near its limit at 88°C"]);
  });

  it("never ran hot, on Home, in Logs or in Games, against a guessed limit", () => {
    const points: HistoryPoint[] = Array.from({ length: 12 }, (_, i) => ({ t: NOW - 2 * 36e5 + i * 6e5, cpu: 60, gpu: 86, busy: true, game: "Doom" }));
    const ctx = insightContext({ kind: "tower", parts: { cpu: { limit: 95 }, gpu: { limit: 88, limitGuess: true } } }, NOW, () => 0);
    expect(weekEvenings(points, ctx).days.flatMap((d) => d.sessions).map((s) => s.kind)).not.toContain("hot");
    expect(weekTemps(points, ctx).days.some((d) => d.hot)).toBe(false);
    const lib = gameLibrary(points, ctx);
    expect(lib.games[0].notes.map((n) => n.kind)).not.toContain("near-limit");
    expect(heatTrend(lib.games[0].sessions, "gpu", lib.limit, lib.limitGuess).sessions[0].hotAfter).toBeNull();
    const samples = points.map((p) => ({ t: p.t, gpu: p.gpu! }));
    expect(summarise({ samples, events: [], intervalMs: 6e5 }, { gpu: 88, gpuGuess: true }).moments).toEqual([]);
    // The same readings against the card's own limit did.
    expect(summarise({ samples, events: [], intervalMs: 6e5 }, { gpu: 88 }).moments.map((m) => m.title)[0]).toMatch(/^Graphics card ran hot/);
  });

  it("isn't called hot in its row either, only above its usual", () => {
    expect(partState({ now: 90, unit: "temp", limit: 88, limitGuess: true, usual: { lo: 70, hi: 80 } })).toBe("above");
    expect(partState({ now: 90, unit: "temp", limit: 88, usual: { lo: 70, hi: 80 } })).toBe("slowing");
  });
});

describe("the close-ups' line", () => {
  const r = (name: string, value: number): Reading => ({ id: name, part: "gpu", name, type: "temperature", value });
  it("is where Rig's own findings warn", () => {
    const at = (o: Parameters<typeof cardLive>[1]) => Object.fromEntries(cardLive([r("GPU Core", 80), r("GPU Hot Spot", 91), r("GPU Memory Junction", 92)], o).temps.map((t) => [t.key, t.hot]));
    expect(at({ coreLimit: 88, maker: "NVIDIA" })).toEqual({ core: 82, hotspot: 102, memory: 100 });
    expect(at({ coreLimit: 88, coreGuess: true, maker: "AMD" })).toEqual({ core: Infinity, hotspot: 107, memory: 100 });
  });
});

describe("a reading against its usual", () => {
  it("has to leave the band by more than noise", () => {
    const fans = { lo: 2411, hi: 2457 };
    expect([2435, 2481, 2700].map((v) => againstUsual(v, fans, "rpm"))).toEqual(["usual", "usual", "usual"]);
    expect([2800, 1990].map((v) => againstUsual(v, fans, "rpm"))).toEqual(["above", "below"]);
    expect([51, 71, 80, 81].map((v) => againstUsual(v, { lo: 73, hi: 78 }, "temp"))).toEqual(["below", "usual", "usual", "above"]);
  });
});

describe("a drive's heat", () => {
  const drive = (media: "nvme" | "hdd", temp: number) => {
    const inv = structuredClone(fixtures.atlas.inv);
    inv.disks = [{ ...inv.disks[0], model: "Test Drive", media }];
    const snap = { at: NOW, elevated: true, game: null, sensors: [{ id: "/nvme/0/temperature/0", hw: "storage", hwName: "Test Drive", type: "temperature", name: "Temperature", value: temp, min: null, max: null }] } as Snapshot;
    return findings({ inv, snap, facts: null, now: NOW }).find((f) => f.id.startsWith("disk-hot"));
  };
  it("is said against the one figure every page gives", () => {
    expect(drive("nvme", 73)).toBeUndefined();
    expect(drive("nvme", 76)!.body).toMatch(/^That's 4° under the 80°C where it slows itself down\./);
    expect(drive("nvme", 76)!.evidence).toEqual(["Drive 76°C, NVMe drives slow down at 80°C"]);
    expect(drive("hdd", 56)!.body).toMatch(/^That's 4° under the 60°C where hard drives wear faster\./);
    expect(drivesNow([{ model: "x", media: "nvme", volumes: [], fills: [], health: { sev: "ok", text: "" }, unknown: [] } as unknown as DriveMap])[0].limit).toBe(80);
  });

  it("never says a hard drive slows itself down", () => {
    const pc = { id: "x", name: "X", kind: "tower", parts: { ssd: { name: "WD", type: "Storage", modelSource: "generic", specs: [], manual: [], temp: 61 } }, readings: [{ id: "t", part: "ssd", name: "Temperature", type: "temperature", value: 61 }],
      drives: [{ model: "WD", media: "hdd", volumes: ["C:"], system: true, fills: [], health: { sev: "ok", text: "" }, unknown: [] }] } as unknown as PC;
    expect(partByPart(pc, [], NOW).rows[0]).toMatchObject({ state: "hot", limit: 60, limitKind: "wears" });
  });
});
