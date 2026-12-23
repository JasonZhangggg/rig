// "Running warm" beside a part's temperature means that temperature is high, not that something else was found on the part.
import { describe, expect, it } from "vitest";
import { buildPC, type Evidence, type Inventory, type PCEvent, type Sensor, type Snapshot } from "../src";
import { fixtures } from "../src/demo";

const forge = fixtures.forge.inv, facts = fixtures.forge.facts, now = Date.parse("2026-12-22T14:00:00Z"), DAY = 864e5;
const s = (id: string, hw: Sensor["hw"], hwName: string, type: Sensor["type"], name: string, value: number): Sensor => ({ id, hw, hwName, type, name, value, min: value, max: value });
const snap = (gpu: number, drives: Sensor[] = []): Snapshot => ({
  at: now, elevated: true, game: null, sensors: [
    s("/cpu/t", "cpu", "Intel", "temperature", "CPU Package", 45), s("/cpu/l", "cpu", "Intel", "load", "CPU Total", 10),
    s("/gpu/t", "gpu", "NVIDIA GeForce GTX 1080", "temperature", "GPU Core", gpu), s("/gpu/l", "gpu", "NVIDIA GeForce GTX 1080", "load", "GPU Core", 97), ...drives,
  ],
});
const pc = (inv: Inventory, at: Snapshot, more: Evidence = {}) => buildPC(inv, at, facts, {}, {}, more);

describe("a part said to run warm", () => {
  it("isn't a cool card whose driver keeps restarting", () => {
    const events: PCEvent[] = [1, 2, 3].map((d) => ({ t: now - d * DAY, kind: "driver", level: "warning", source: "Display", id: 4101, message: "Display driver nvlddmkm stopped responding and has successfully recovered." }) as PCEvent);
    const p = pc(forge, snap(40), { events, history: [], now });
    expect(p.issues!.some((i) => i.part === "gpu" && i.severity === "warn")).toBe(true);
    expect(p.parts!.gpu.warn).toBe(false);
    expect(p.stats!.find((x) => x.label === "GPU")!.warn).toBe(false);
  });

  it("isn't a cool drive that's nearly full, or one beside another drive that's hot", () => {
    const full = { ...forge, volumes: forge.volumes.map((v) => (v.letter === "C:" ? { ...v, freeGb: 10 } : v)) };
    expect(pc(full, snap(40)).issues!.some((i) => i.part === "ssd" && i.severity === "warn")).toBe(true);
    expect(pc(full, snap(40)).parts!.ssd.warn).toBe(false);
    const mx = forge.disks.find((d) => d.media === "ssd")!;
    const p = pc(forge, snap(40, [s(`/ssd/${mx.number}/temperature/0`, "storage", mx.model, "temperature", "Temperature", 68)]));
    expect(p.issues!.some((i) => i.id.startsWith("disk-hot-"))).toBe(true);
    expect(p.parts!.ssd.warn).toBe(false);
  });

  it("is a card near its limit, and a Windows drive that's hot", () => {
    expect(pc(fixtures.atlas.inv, { ...snap(96), sensors: snap(96).sensors.map((x) => (x.hw === "gpu" ? { ...x, hwName: fixtures.atlas.inv.gpus.find((g) => !g.integrated)!.name } : x)) }).parts!.gpu.warn).toBe(true);
    const c = forge.disks.find((d) => d.number === forge.volumes.find((v) => v.letter === "C:")!.disk)!;
    expect(pc(forge, snap(40, [s(`/nvme/${c.number}/temperature/0`, "storage", c.model, "temperature", "Composite Temperature", 78)])).parts!.ssd.warn).toBe(true);
  });
});
