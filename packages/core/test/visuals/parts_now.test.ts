import { describe, expect, it } from "vitest";
import { buildVisual, type BarsVisual, type PC, type VisualData } from "../../src";
import { MIN, NOW, pcData } from "./pc";

const heat = async (temps: Record<string, number | undefined>, over: Partial<PC> = {}): Promise<VisualData> => {
  const d = await pcData(), parts = Object.fromEntries(Object.entries(d.view.parts!).map(([id, p]) => [id, id in temps ? { ...p, temp: temps[id] } : p]));
  return { ...d, view: { ...d.view, parts, seenAt: new Date(NOW).toISOString(), ...over } };
};
async function shown(d: VisualData) {
  const built = await buildVisual({ what: "parts_now" }, d);
  if ("none" in built) throw new Error(built.none);
  return { v: built.visual as BarsVisual, says: built.says };
}

describe("every part right now", () => {
  it("leads with the one closest to its own limit, and calls a drive's the usual one", async () => {
    const { v, says } = await shown(await heat({ gpu: 60, cpu: 82, ssd: 45 }));
    expect(v.rows).toEqual([{ name: "Processor", v: 82, of: 89, lead: true }, { name: "Graphics card", v: 60, of: 90 }, { name: "Drive", v: 45, of: 80, guess: true }]);
    expect(v.sub).toBe("Tue, Nov 17, 9:00 PM");
    expect(v.note).toBeUndefined();
    expect(says).toContain("Drive: 45°C of about 80°C");
    expect(says).toContain("Furthest along to its limit: Processor, 7° under. None is running hot.");
  });

  it("says a part is running hot near its limit, before it's there", async () => {
    const { v, says } = await shown(await heat({ gpu: 86, cpu: 50 }));
    expect(v.rows[0].look).toBeUndefined();
    expect(says).toContain("Running hot, within 6° of its limit or past it: Graphics card.");
  });

  it("marks a part at its limit, but not a laptop's processor working as it's built to", async () => {
    expect((await shown(await heat({ gpu: 90, cpu: 50 }))).v.rows[0]).toMatchObject({ name: "Graphics card", look: true });
    const d = await heat({ cpu: 89, gpu: 50 }, { kind: "laptop", issues: [] });
    d.view.parts!.cpu = { ...d.view.parts!.cpu, load: 90 };
    const [row] = (await shown(d)).v.rows;
    expect(row).toMatchObject({ name: "Processor", says: "as it's built to run" });
    expect(row.look).toBeUndefined();
  });

  it("says which part it can't read", async () => {
    const { v } = await shown(await heat({ gpu: undefined }));
    expect(v.rows.map((r) => r.name)).not.toContain("Graphics card");
    expect(v.note).toBe("Rig has no reading for the graphics card right now.");
  });

  it("doesn't pass old readings for now, or draw without any", async () => {
    const old = await buildVisual({ what: "parts_now" }, await heat({}, { pausedSince: new Date(NOW - 90 * MIN).toISOString() }));
    expect(old).toEqual({ none: "Rig's last reading of this PC is from Tue, Nov 17, 7:30 PM, so it can't say how its temperatures are right now." });
    expect(await buildVisual({ what: "parts_now" }, await heat({ gpu: undefined, cpu: undefined, ssd: undefined }))).toEqual({ none: "Rig has no temperature readings from this PC right now." });
  });
});
