// What GPU-Z, CPU-Z, HWiNFO and CrystalDiskInfo show, field by field, and where Rig shows it. test/coverage.test.ts holds
// Rig to it, so a part's info can't go missing from a release without a failed check. Not in the app's bundle: only the
// tests read it.

import type { SheetPart } from "./model";

export interface CoverageRow {
  tool: "GPU-Z" | "CPU-Z" | "HWiNFO" | "CrystalDiskInfo" | "AIDA64" | "HWMonitor" | "MSI Afterburner";
  where: string;
  field: string;
  /** The facts that show it (fields/*.json), or the live sensors (readings/*.json), or the page that does. */
  facts?: string[];
  readings?: string[];
  page?: string;
  /** Why Rig doesn't show it: a real limit, said in words. */
  no?: string;
}
export type Coverage = Record<SheetPart, CoverageRow[]>;
