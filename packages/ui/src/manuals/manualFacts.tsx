// The board manual's facts, read once per manual and kept on this device. When the on-screen PC's board manual has been
// read, Rig keeps what its spec and slot pages say (the most memory, the slot order, the M.2 slots, the fan headers,
// BIOS Flashback), each with its page, so Upgrades and the part pages can quote it and open that page. The reading is
// kept under the manual's id and page count, so its pages always open the manual they came from, and a replaced
// manual is read again.

import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { FactsReading, Manual, ManualFacts, ManualLine, RigClient } from "@rig/core";
import { useActions, useStillPC } from "../state";
import { useManuals } from "./useManuals";
import { useAiBlock } from "../ai/AiNeeded";
import { openManual } from "./viewerState";

const PREFIX = "rig-manual-facts:";
/** Kept for a manual the reader found nothing in, so it isn't read again. */
const NONE = "none";

type Kept = FactsReading | typeof NONE;

const keyOf = (m: Pick<Manual, "id" | "pageCount">) => `${m.id}:${m.pageCount ?? 0}`;

/** What this device keeps for the manual: its facts, NONE when it has none, or undefined when it hasn't been read. */
function kept(key: string): Kept | undefined {
  try {
    const v = localStorage.getItem(PREFIX + key);
    return v === null ? undefined : v === NONE ? NONE : (JSON.parse(v) as FactsReading);
  } catch { return undefined; }
}

function keep(key: string, r: Kept) {
  try { localStorage.setItem(PREFIX + key, r === NONE ? NONE : JSON.stringify(r)); } catch { /* storage full or off: read again next time */ }
}

const facts = (r: Kept | undefined) => (r && r !== NONE ? r : null);

// One read per manual while the app is open, however many screens ask.
const runs = new Map<string, Promise<FactsReading | null>>();

/**
 * The manual's facts: kept on this device, else read once by the client. Null when there are none. A read that finds
 * nothing is kept as such, so it isn't paid for again; a read that fails can be tried again a minute later.
 */
export function factsFor(client: RigClient, pcId: string, m: Manual): Promise<FactsReading | null> {
  const key = keyOf(m);
  const had = kept(key);
  if (had) return Promise.resolve(facts(had));
  let run = runs.get(key);
  if (!run) {
    run = (client.manualFacts?.(pcId, m.id) ?? Promise.resolve(null)).then(
      (f) => {
        if (!f) { keep(key, NONE); return null; }
        const { manualId: _id, ...r } = f;
        keep(key, r);
        return r;
      },
      () => { setTimeout(() => runs.delete(key), 60_000); return null; },
    );
    runs.set(key, run);
  }
  return run;
}

/** For tests: forget the reads started so far. */
export function forgetFactRuns() { runs.clear(); }

const shown = new Map<string, FactsReading | null>();
const listeners = new Set<() => void>();
const announce = (key: string, r: FactsReading | null) => { shown.set(key, r); listeners.forEach((f) => f()); };

/**
 * The on-screen PC's board manual facts, tied to its own copy of the manual so each page opens there. Starts the read
 * once the manual has been read, when Rig's AI can run; a manual read before is used either way.
 */
export function useManualFacts(): ManualFacts | null {
  const { client } = useActions();
  const pc = useStillPC();
  const { manuals } = useManuals();
  const ai = !useAiBlock();
  const m = manuals?.find((x) => x.kind === "motherboard" && x.indexed);
  const key = m ? keyOf(m) : "";
  const reading = useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => shown.get(key) ?? null, () => null);
  useEffect(() => {
    if (!m) return;
    const had = kept(key);
    if (had) { announce(key, facts(had)); return; }
    if (!ai || !client.manualFacts) return;
    let live = true;
    void factsFor(client, pc.id, m).then((r) => { if (live) announce(key, r); });
    return () => { live = false; };
  }, [key, ai]); // eslint-disable-line react-hooks/exhaustive-deps
  const id = m?.id;
  return useMemo(() => (id && reading ? { ...reading, manualId: id } : null), [id, reading]);
}

/** "Page 7", opening the manual there. Its name says whose page it is. */
export function PageLink({ manualId, page }: { manualId: string; page: number }) {
  return <button type="button" className="f-link mf-page" aria-label={`Your manual, page ${page}`} onClick={() => openManual(manualId, page)}>Page {page}</button>;
}

/** One fact from the manual in a sentence, with its page. */
export function ManualQuote({ line, manualId, className = "muted" }: { line: ManualLine; manualId: string; className?: string }) {
  return <p className={`mf-quote ${className}`}>{line.text} <PageLink manualId={manualId} page={line.page} /></p>;
}

/** A part page's "From your manual" lines. Nothing until Rig has the facts. */
export function FromManual({ lines, manualId }: { lines: ManualLine[]; manualId: string }) {
  if (!lines.length) return null;
  return (
    <section className="part-side-sec mf" aria-labelledby="mf-h">
      <h2 id="mf-h" className="part-side-h">From your manual</h2>
      {lines.map((l) => <ManualQuote key={l.text} line={l} manualId={manualId} className="" />)}
    </section>
  );
}
