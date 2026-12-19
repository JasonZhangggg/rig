// What Home says when nothing needs a look: only what Rig had readings for.
import { describe, expect, it } from "vitest";
import { buildPC, type Snapshot, type SystemFacts } from "../src";
import { fixtures } from "../src/demo";

const inv = () => ({ ...structuredClone(fixtures.atlas.inv), displays: [] });
// Settings Rig read, with nothing in them to point out.
const calm = { ...structuredClone(fixtures.atlas.facts), startupApps: [], security: {}, boots: [] } as unknown as SystemFacts;
const snap: Snapshot = {
  at: Date.UTC(2026, 11, 13, 12), elevated: true,
  sensors: [{ id: "/intelcpu/0/temperature/0", hw: "cpu", hwName: "CPU", type: "temperature", name: "CPU Package", value: 42, min: null, max: null }],
};
const allGood = (s: Snapshot | null, facts: SystemFacts | null = calm) => {
  const pc = buildPC(inv(), s, facts);
  return pc.issues!.find((i) => i.id === "all-good")?.body;
};

describe("nothing needs a look", () => {
  it("doesn't say temperatures look normal before Rig has any", () => {
    expect(allGood(null, null)).not.toMatch(/temperature/i);
    expect(allGood(null, null)).toBe("Storage looks normal.");
  });

  it("names temperatures, storage and settings once Rig has all three", () => {
    expect(allGood(snap)).toBe("Temperatures, storage and settings look normal.");
  });

  it("says when it has nothing at all to go on", () => {
    expect(allGood(null, null)?.length).toBeGreaterThan(0);
    const bare = buildPC({ ...inv(), volumes: [] }, null, null);
    expect(bare.issues!.find((i) => i.id === "all-good")?.body).toBe("Rig doesn't have readings from this PC yet.");
  });
});
