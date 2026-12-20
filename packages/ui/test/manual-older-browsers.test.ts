// Reading a manual on a browser from before late 2025 (Chrome 131, Safari 18.1,
// iOS 17): the real pdf.js opens the PDF and reads its pages. Recent pdf.js
// calls Uint8Array's toHex and Map's getOrInsertComputed, which such browsers
// don't have, so they're taken away here the way those browsers lack them.
// In Node pdf.js runs its worker in the same thread, so the worker sees this too.
import { afterAll, describe, expect, it } from "vitest";
import { renderSampleManual, sampleBoardManual } from "@rig/core/demo";

const missing: [object, string][] = [
  [Uint8Array.prototype, "toHex"], [Uint8Array.prototype, "setFromHex"], [Uint8Array.prototype, "toBase64"], [Uint8Array.prototype, "setFromBase64"],
  [Uint8Array, "fromHex"], [Uint8Array, "fromBase64"],
  [Map.prototype, "getOrInsert"], [Map.prototype, "getOrInsertComputed"], [WeakMap.prototype, "getOrInsert"], [WeakMap.prototype, "getOrInsertComputed"],
  [Math, "sumPrecise"],
];
const saved = missing.map(([o, k]) => [o, k, Object.getOwnPropertyDescriptor(o, k)] as const);
for (const [o, k] of missing) delete (o as Record<string, unknown>)[k];
afterAll(() => {
  for (const [o, k, d] of saved) { delete (o as Record<string, unknown>)[k]; if (d) Object.defineProperty(o, k, d); }
});

describe("A manual on an older browser", () => {
  it("opens the PDF and reads every page", async () => {
    expect(typeof (new Uint8Array() as unknown as { toHex?: unknown }).toHex).toBe("undefined");
    const { readPdf } = await import("../src/manuals/pdf");
    const sample = renderSampleManual(sampleBoardManual("ASUS", "ROG STRIX B650-A"));
    const read = await readPdf(sample.bytes.slice().buffer);
    expect(read.pageCount).toBe(sample.pages.length);
    expect(read.pages[0].text).toContain("ROG STRIX B650-A");
  }, 15_000);
});
