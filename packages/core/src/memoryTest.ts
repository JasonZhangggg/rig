// Windows Memory Diagnostic: scheduled by Rig's own native op for the next
// start, and its result read back from Windows' System log after it ran.
//
// The op sets the boot manager's one-time boot sequence to Windows' own
// memory test entry ({memdiag}) with System32's bcdedit, by its full path, and
// nothing else of bcdedit. "restartNow" then restarts in a minute with Cancel,
// like the restart into firmware setup. Undo (or Cancel) takes the memory test
// back out of the one-time sequence. Windows runs the test once, starts as
// usual, and logs the result (Microsoft-Windows-MemoryDiagnostics-Results:
// 1101 or 1201 no errors, 1102 or 1202 errors).

import type { DiffRow } from "./model";
import { memoryTest } from "./changes";
import { stopCode, stopCodes } from "./diagnose";
import type { PCEvent, RawEvent } from "./recordings";

export type MemoryTestWhen = "nextRestart" | "restartNow";

/** Schedules Windows Memory Diagnostic for the next start, and with "restartNow" restarts in a minute. Takes nothing else. */
export interface MemoryTestOp { name: "memoryTest"; when: MemoryTestWhen }

export const MEMORY_TEST_WORDS = {
  title: { nextRestart: "Set Windows' memory test for the next restart", restartNow: "Restarted to test memory" },
  tier: "Restarts into Windows' memory test, which takes about 15 to 30 minutes before Windows starts. You can't use the PC while it runs.",
  row: ["Next restart", "Windows", "Memory test first"] as DiffRow,
  /** What the test does, on the card. */
  does: "Windows Memory Diagnostic checks every part of memory for errors before Windows starts. It changes nothing, and Windows logs the result.",
  undo: { nextRestart: "Yes. Undo takes the test off the next restart.", restartNow: "Cancel stops the restart during that minute and takes the test off the next restart." },
} as const;

export function canonicalMemoryTest(raw: Record<string, unknown>): MemoryTestOp | string {
  return raw.when === "nextRestart" || raw.when === "restartNow" ? { name: "memoryTest", when: raw.when } : "when must be nextRestart or restartNow.";
}

/** The card's and the changes log's row, in a few words: from the helper's read when it has one ("Next restart: Starts Windows"). */
export function memoryTestRows(_op: MemoryTestOp, before?: string, after?: string): DiffRow[] {
  const [place, was, to] = MEMORY_TEST_WORDS.row;
  return [[place, nextRestart(before) ?? was, nextRestart(after) ?? to]];
}

/** What the helper's line says the next restart does, in the row's words, or null. */
function nextRestart(line: string | undefined): string | null {
  const said = /^Next restart: (.+)$/m.exec(line ?? "")?.[1]?.trim();
  if (!said) return null;
  return /^Tests memory/.test(said) ? MEMORY_TEST_WORDS.row[2] : /^Starts Windows/.test(said) ? MEMORY_TEST_WORDS.row[1] : "Something else once";
}

/** Whether the helper's read says the memory test is already set for the next restart. */
export const memoryTestSet = (line: string | undefined) => /^Next restart: Tests memory/m.test(line ?? "");

// ----- The result, from Windows' log -----

export interface MemoryTestResult { verdict: "passed" | "failed"; t: number }

/** The newest memory test result in the events, or null when Windows logged none. */
export function lastMemoryTest(events: readonly Pick<RawEvent, "t" | "source" | "message" | "id">[] | undefined): MemoryTestResult | null {
  let best: MemoryTestResult | null = null;
  for (const e of events ?? []) {
    const verdict = memoryTest(e);
    if (verdict && (!best || e.t > best.t)) best = { verdict, t: e.t };
  }
  return best;
}

const DAY = 864e5;
/** Blue screens this recent with a memory stop code make the test the page's main button. */
export const MEMORY_CRASH_DAYS = 30;

/** The blue screens in the last month whose stop code points at memory (0x1A, 0x50 and the like), newest first, one per minute. */
export function memoryCrashes(events: readonly PCEvent[] | undefined, now: number): { t: number; code: string }[] {
  const out: { t: number; code: string }[] = [];
  for (const e of [...(events ?? [])].sort((a, b) => b.t - a.t)) {
    if (e.kind !== "crash" || !/bugcheck|systemerrorreporting/i.test(e.source) || now - e.t > MEMORY_CRASH_DAYS * DAY || e.t > now) continue;
    const c = stopCode(e.message);
    if (c == null || stopCodes[c]?.points !== "memory") continue;
    // Windows logs each blue screen from two sources a moment apart.
    if (out.some((x) => Math.abs(x.t - e.t) < 60_000)) continue;
    out.push({ t: e.t, code: `0x${c.toString(16).toUpperCase()} ${stopCodes[c].name}` });
  }
  return out;
}

/** The result as one short chip and a line, for the memory page. */
export function memoryTestChip(r: MemoryTestResult): { tone: "ok" | "bad"; text: string; line: string } {
  const day = new Date(r.t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return r.verdict === "passed"
    ? { tone: "ok", text: `No memory errors found, ${day}`, line: "Windows' memory test checked every part of memory and found nothing wrong." }
    : { tone: "bad", text: "Windows found memory errors", line: `Windows' memory test on ${day} found errors. Memory with errors causes crashes and damaged files.` };
}

/** What to do after a failed test, in order. */
export const MEMORY_FAILED_STEPS = [
  "Turn off XMP or EXPO in the BIOS, so memory runs at its standard speed, and test again.",
  "If it still fails, test one stick at a time: leave one in, test, then swap.",
  "The stick that fails on its own is the bad one. Most memory has a lifetime warranty.",
] as const;

/** For Ask's PC block: the last result and when, and the memory crashes behind it. Rig's own words, nothing from the log's text. */
export function memoryTestFact(events: readonly PCEvent[] | undefined, now: number) {
  const last = lastMemoryTest(events);
  const crashes = memoryCrashes(events, now);
  if (!last && !crashes.length) return undefined;
  return {
    ...(last ? { last: { t: last.t, result: last.verdict === "passed" ? "no errors" : "errors found" } } : { last: "none in Windows' log" }),
    ...(crashes.length ? { memoryCrashes30Days: crashes.length } : {}),
  };
}
