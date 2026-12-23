// A graphics card whose own limit Rig doesn't know (every AMD and Intel card, every laptop's NVIDIA chip, the GTX 1650, GTX
// 900 and older): warm is left alone, and a temperature no card like it should reach is said everywhere at once.
import { describe, expect, it } from "vitest";
import { cardLive, hotFrom, insightContext, standing, summarise, weekTemps, type HistoryPoint, type PC, type Sensor } from "../src";
import { inv, rig } from "./livePc";

const MIN = 60_000;
type Gpu = ReturnType<typeof inv>["gpus"][number];
/** After 20 minutes at full load, with its fan spinning: what Home shows. */
async function after(temp: number, name: string, vendor: Gpu["vendor"], kind: "tower" | "laptop" = "tower", chips: Gpu[] = []) {
  const base = inv();
  const fan: Sensor = { id: "/gpu-nvidia/0/fan/1", hw: "gpu", hwName: "NVIDIA GeForce GTX 1080", type: "fan", name: "GPU Fan 1", value: 2800, min: 0, max: 2800 };
  const r = rig({ read: () => ({ gpu: temp, gpuLoad: 97, drop: /gpu-nvidia\/0\/fan/, extra: [fan] }), inventory: () => inv({ gpus: [...chips, { ...base.gpus[0], name, vendor }], machine: { ...base.machine, kind } }) });
  await r.client.start(); await r.run(20 * MIN, 5000);
  const pc: PC = r.client.view(); r.client.stop();
  return { alerts: (pc.alerts ?? []).map((a) => a.title), heat: (pc.issues ?? []).filter((i) => /^gpu-(hot|warm)$/.test(i.id)).map((i) => `${i.severity}: ${i.title}`), warn: !!pc.parts!.gpu.warn, health: pc.health, text: JSON.stringify([pc.alerts, pc.issues]) };
}

describe("a card whose limit Rig only guesses", () => {
  for (const [name, vendor, kind, fine, bad] of [
    ["NVIDIA GeForce GTX 1650", "nvidia", "tower", 94, 100],
    ["NVIDIA GeForce RTX 4060 Laptop GPU", "nvidia", "laptop", 93, 100],
    ["AMD Radeon RX 580", "amd", "tower", 97, 105],
    ["Intel(R) Arc(TM) A770 Graphics", "intel", "tower", 97, 105],
  ] as const) {
    it(`${name}: quiet at ${fine}°C, and an alert, a finding, the score and amber together at ${bad}°C`, async () => {
      const ok = await after(fine, name, vendor, kind), hot = await after(bad, name, vendor, kind);
      expect(ok).toMatchObject({ alerts: [], heat: [], warn: false });
      const title = `Graphics card is at ${bad}°C, hotter than cards like it should run`;
      // The alert stands for the finding on Home, which is still in the list for the score and the part.
      expect(hot).toMatchObject({ alerts: [title], heat: [`bad: ${title}`], warn: true });
      expect(hot.health).toBeLessThan(ok.health - 5);
      expect(hot.text).toMatch(/Cards like it usually slow themselves down near \d+°C/);
      expect(hot.text).not.toContain("its 88°C limit");
      if (kind === "laptop") expect(hot.text).not.toMatch(/intake filters/);
    });
  }

  it("holds for a laptop's dedicated chip beside the one in the processor", async () => {
    const built: Gpu = { name: "Intel(R) Iris(R) Xe Graphics", vendor: "intel", integrated: true };
    const hot = await after(101, "NVIDIA GeForce GTX 1080", "nvidia", "laptop", [built]);
    expect(hot.alerts).toEqual(["Graphics card is at 101°C, hotter than cards like it should run"]);
    expect(hot.warn).toBe(true);
  });

  it("a card whose limit is known keeps its own words", async () => {
    expect(await after(95, "NVIDIA GeForce GTX 1080", "nvidia")).toMatchObject({ alerts: ["Graphics card is staying at its 94°C limit"], heat: ["bad: Graphics card is at its 94°C limit"], warn: true });
  });

  it("is amber at the same temperature in the close-ups, the range, Home's week and a recording", () => {
    expect([hotFrom(88, true), hotFrom(100, true), hotFrom(95, true)]).toEqual([100, 105, 105]);
    const core = (t: number) => cardLive([{ id: "c", part: "gpu", name: "GPU Core", type: "temperature", value: t }], { coreLimit: 88, coreGuess: true, maker: "NVIDIA" }).temps[0];
    expect(100 >= core(100).hot).toBe(true);
    expect(99 >= core(99).hot).toBe(false);
    expect(standing(100, 88, null, true)).toBe("over");
    expect(standing(97, 88, null, true)).toBe("unknown");
    const now = Date.UTC(2026, 10, 26, 21);
    const at = (gpu: number): HistoryPoint[] => Array.from({ length: 12 }, (_, i) => ({ t: now - 2 * 36e5 + i * 6e5, cpu: 60, gpu, busy: true, game: "Doom" }));
    const ctx = insightContext({ kind: "tower", parts: { cpu: { limit: 95 }, gpu: { limit: 88, limitGuess: true } } }, now, () => 0);
    expect(weekTemps(at(101), ctx).days.some((d) => d.hot)).toBe(true);
    expect(weekTemps(at(95), ctx).days.some((d) => d.hot)).toBe(false);
    const m = summarise({ samples: at(101).map((p) => ({ t: p.t, gpu: p.gpu! })), events: [], intervalMs: 6e5 }, { gpu: 88, gpuGuess: true }).moments[0];
    expect(m.title).toMatch(/^Graphics card ran hot/);
    expect(m.detail).toContain("Cards like it usually slow down near 88°C.");
    expect(m.detail).not.toMatch(/Its safe limit/);
  });
});
