import { describe, expect, it } from "vitest";
import { HistoryWindow, buildPC, driveMaps, findings, type Inventory, type Sensor, type Snapshot } from "../src";
import { fixtures } from "../src/demo";

const MODEL = "Samsung SSD 990 PRO 2TB";

/** The demo desktop with a second drive the same model as its first, as Windows disk 1. */
function twins(): Inventory {
  const inv = structuredClone(fixtures.atlas.inv);
  inv.disks = [inv.disks[0], { ...inv.disks[0], number: 1 }];
  return inv;
}

const temp = (disk: number, value: number): Sensor =>
  ({ id: `/nvme/${disk}/temperature/0`, hw: "storage", hwName: MODEL, type: "temperature", name: "Composite Temperature", value, min: null, max: null });

/** The first drive resting at 41°C, the second hot at 82°C; LibreHardwareMonitor gives both the model's name. */
const snap: Snapshot = { at: 0, elevated: true, game: null, sensors: [temp(0, 41), temp(1, 82)] };

describe("two drives of the same model", () => {
  it("each shows its own temperature, not the first one's", () => {
    const maps = driveMaps(twins(), null, snap).filter((m) => m.temp != null);
    expect(maps.map((m) => m.temp)).toEqual([41, 82]);
  });

  it("flags only the hot one, and each drive's issue keeps its own id", () => {
    const hot = findings({ inv: twins(), snap, facts: null }).filter((f) => f.id.startsWith("disk-hot-"));
    expect(hot).toHaveLength(1);
    expect(hot[0].title).toMatch(/is at 82°C$/);
    expect(hot[0].id).toBe(`disk-hot-${MODEL}#1`);
  });

  it("gives Home, the drive's page and history the main drive's reading", () => {
    expect(buildPC(twins(), snap, null).parts?.ssd?.temp).toBe(41);
    const w = new HistoryWindow(0, undefined, MODEL, 0);
    w.add(snap);
    expect(w.point().drive).toBe(41);
  });
});
