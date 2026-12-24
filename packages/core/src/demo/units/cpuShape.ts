// A made-up processor's layout and caches, in the two tables the helper gives for a real one (CpuFacts.cs), from a line
// for each run of alike cores.
import type { FactTable } from "../../sheet/model";

/** KB and ways. */
type Size = [kb: number, ways: number];
export interface CoreRun {
  kind: string;
  cores: number;
  /** Threads a core. */
  smt?: number;
  l1d: Size;
  l1i: Size;
  l2: Size;
  /** How many of these cores share an L2. */
  share?: number;
  /** The L3 these cores share. Runs with the same number share one. None: they have no part in any. */
  l3?: { group: number; size: Size };
  rank?: (number | null)[];
}

export function cpuShape(runs: CoreRun[]): { layout: FactTable; caches: FactTable } {
  const layout: FactTable = { cols: ["Core", "Kind", "Threads", "L2 group", "L2 KB", "L3 group", "L3 KB", "NUMA node", "Clock rank"], rows: [] };
  const caches: FactTable = { cols: ["Cache", "Cores", "Count", "KB", "Ways", "Line bytes", "Shared by"], rows: [] };
  const counted: Record<string, number> = {};
  let thread = 0, l2 = -1;
  for (const r of runs) for (let i = 0; i < r.cores; i++) {
    const smt = r.smt ?? 1;
    if (i % (r.share ?? 1) === 0) l2++;
    layout.rows.push([counted[r.kind] = (counted[r.kind] ?? 0) + 1, r.kind, smt > 1 ? `${thread}-${thread + smt - 1}` : `${thread}`, l2, r.l2[0], r.l3?.group ?? null, r.l3?.size[0] ?? null, 0, r.rank?.[i] ?? null]);
    thread += smt;
  }
  const kinds = [...new Set(runs.map((r) => r.kind))];
  const add = (name: string, kind: string | null, count: number, [kb, ways]: Size, share: number) => {
    const same = caches.rows.find((x) => x[0] === name && x[1] === kind && x[3] === kb && x[4] === ways && x[6] === share);
    if (same) same[2] = Number(same[2]) + count; else caches.rows.push([name, kind, count, kb, ways, 64, share]);
  };
  const of = (r: CoreRun) => (kinds.length > 1 ? r.kind : null);
  for (const r of runs) add("L1 data", of(r), r.cores, r.l1d, 1);
  for (const r of runs) add("L1 instruction", of(r), r.cores, r.l1i, 1);
  for (const r of runs) add("L2", of(r), r.cores / (r.share ?? 1), r.l2, r.share ?? 1);
  for (const g of new Set(runs.flatMap((r) => r.l3?.group ?? []))) {
    const on = runs.filter((r) => r.l3?.group === g);
    add("L3", kinds.length > 1 && new Set(on.map((r) => r.kind)).size === 1 ? on[0].kind : null, 1, on[0].l3!.size, on.reduce((n, r) => n + r.cores, 0));
  }
  return { layout, caches };
}
