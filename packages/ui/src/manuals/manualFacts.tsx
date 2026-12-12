// The board manual's facts, read once per board model and kept on this device, the way its layout is. When the
// on-screen PC's board manual has been read, Rig keeps what its spec and slot pages say (the most memory, the slot
// order, the M.2 slots, the fan headers, BIOS Flashback), each with its page, so Upgrades and the part pages can quote
// it and open that page.

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { boardKey, type FactsReading, type Manual, type ManualFacts, type ManualLine, type RigClient } from "@rig/core";
import { useActions, useStillPC } from "../state";
import { useManuals } from "./useManuals";
import { useAiBlock } from "../ai/AiNeeded";
import { openManual } from "./viewerState";

const PREFIX = "rig-manual-facts:";

function kept(m: Pick<Manual, "maker" | "model">): FactsReading | null {
  try {
    const v = localStorage.getItem(PREFIX + boardKey(m.maker, m.model));
    return v ? (JSON.parse(v) as FactsReading) : null;
  } catch { return null; }
}

function keep(m: Pick<Manual, "maker" | "model">, r: FactsReading) {
  try { localStorage.setItem(PREFIX + boardKey(m.maker, m.model), JSON.stringify(r)); } catch { /* storage full or off: read again next time */ }
}

// One read per board model while the app is open, however many screens ask.
const runs = new Map<string, Promise<FactsReading | null>>();

/** The board's facts: kept on this device, else read once from the manual by the client. Null when there are none. */
export function factsFor(client: RigClient, pcId: string, m: Manual): Promise<FactsReading | null> {
  const key = boardKey(m.maker, m.model);
  const had = kept(m);
  if (had) return Promise.resolve(had);
  let run = runs.get(key);
  if (!run) {
    run = (client.manualFacts?.(pcId, m.id) ?? Promise.resolve(null)).then(
      (f) => { if (!f) return null; const { manualId: _id, ...r } = f; keep(m, r); return r; },
      () => null,
    );
    runs.set(key, run);
    // A miss can be tried again later; facts are kept anyway.
    void run.then((r) => { if (!r) setTimeout(() => runs.delete(key), 60_000); });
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
 * once the manual has been read, when Rig's AI can run; a board read before is used either way.
 */
export function useManualFacts(): ManualFacts | null {
  const { client } = useActions();
  const pc = useStillPC();
  const { manuals } = useManuals();
  const ai = !useAiBlock();
  const m = manuals?.find((x) => x.kind === "motherboard" && x.indexed);
  const key = m ? boardKey(m.maker, m.model) : "";
  const facts = useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => shown.get(key) ?? null, () => null);
  useEffect(() => {
    if (!m) return;
    const had = kept(m);
    if (had) { announce(key, had); return; }
    if (!ai || !client.manualFacts) return;
    let live = true;
    void factsFor(client, pc.id, m).then((r) => { if (live) announce(key, r); });
    return () => { live = false; };
  }, [key, m?.id, ai]); // eslint-disable-line react-hooks/exhaustive-deps
  const id = m?.id;
  return useMemo(() => (id && facts ? { ...facts, manualId: id } : null), [id, facts]);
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
