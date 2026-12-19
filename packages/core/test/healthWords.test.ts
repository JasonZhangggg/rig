import { describe, expect, it } from "vitest";
import { buildPC, safetyRows, sleepWhen, suggestUpgrades, type Inventory } from "../src";
import { fixtures } from "../src/demo";

/** A local time, as the person's clock shows it. */
const at = (s: string) => new Date(s).getTime();

describe("health words say the same day the calendar does", () => {
  it("calls a sleep that began this evening this evening, not last night", () => {
    expect(sleepWhen({ from: at("2026-11-28T19:00:00") }, at("2026-11-28T23:30:00"))).toBe("This evening");
    expect(sleepWhen({ from: at("2026-11-27T22:00:00") }, at("2026-11-28T09:30:00"))).toBe("Last night");
    expect(sleepWhen({ from: at("2026-11-28T01:00:00") }, at("2026-11-28T09:30:00"))).toBe("Last night");
  });

  it("counts a copy or update from late last night as yesterday, not today", () => {
    const now = at("2026-11-28T08:00:00");
    const late = at("2026-11-27T23:00:00");
    const rows = safetyRows({ readAt: now, updates: { lastInstalledAt: late, restartPending: false }, backup: { fileHistoryAt: late } }, now);
    expect(rows.find((r) => r.id === "backup")!.line).toBe("File History copied yesterday");
    expect(rows.find((r) => r.id === "updates")!.line).toMatch(/^Last update yesterday/);
  });
});

describe("a worn battery", () => {
  /** Pebble with a battery that holds this share of its first charge. */
  const pebble = (share: number): Inventory => {
    const inv = structuredClone(fixtures.pebble.inv);
    inv.battery = { ...inv.battery!, designWh: 100, fullWh: share };
    return inv;
  };
  const upgrade = (inv: Inventory) => suggestUpgrades(inv).find((u) => u.part === "Battery")!;
  const flagged = (inv: Inventory) => (buildPC(inv, null, null).issues ?? []).some((i) => i.id === "battery");

  it("is worth replacing in Upgrades exactly when Home says so", () => {
    for (const share of [65, 69, 70, 72, 80]) {
      const replace = upgrade(pebble(share)).fit === "fits";
      expect(replace).toBe(flagged(pebble(share)));
    }
    expect(upgrade(pebble(72))).toMatchObject({ fit: "later", detail: "Most people replace it below 70%." });
    expect(upgrade(pebble(65))).toMatchObject({ fit: "fits", title: "Replace the battery" });
  });
});
