// Rig's tuning advice for the PC on screen, worked out once: a week of the background log takes a moment to go through, so
// the answer is kept per PC and never worked out again because a reading came in.
import { useEffect, useMemo, useState } from "react";
import { isChange, keyOf, logOf, tuningOf, undone, weekLogs, type AdviceInput, type PC, type PCEvent, type Recording, type RigClient, type SheetPart, type Tuning } from "@rig/core";
import { readValue, useHistory, useRead } from "../../reads";
import { useActions, useAppSelector, useData } from "../../state";
import { useTests } from "../test/useTests";
import { useSupplyWatts } from "../upgrades/Shop";
import { useTypedTimings } from "./TimingsAsk";
import { useRuns } from "./runs";

const NOTHING: Tuning = { advice: [], shut: null };
const quick = new WeakMap<object, Set<SheetPart>>();

/** What the parts themselves say, without the log: a new reading isn't one of them. */
const same = (a: PC, b: PC) => a.id === b.id && a.kind === b.kind && a.units === b.units && a.displays === b.displays && a.optane === b.optane && a.cooler === b.cooler && a.drives === b.drives && !a.readings?.length === !b.readings?.length;

/**
 * The parts with a Tuning tab: something to try, to find out first or that can't be had. What's only right already is said on Tune.
 * Worked out from the parts alone, so the tab is there as the page opens and doesn't come in
 * once the log is read.
 */
export function tunedParts(pc: PC): Set<SheetPart> {
  if (!pc.units?.length) return NO_PARTS;
  let parts = quick.get(pc.units);
  if (!parts) {
    parts = new Set(tuningOf({ pc, now: Date.now() }).advice.filter((a) => a.state !== "right").map((a) => a.part));
    if (pc.readings?.length) quick.set(pc.units, parts);
  }
  return parts;
}
const NO_PARTS: Set<SheetPart> = new Set();

const answers = new WeakMap<RigClient, Map<string, { of: unknown[]; tuning: Tuning }>>();
export function useTuning(): { tuning: Tuning; reading: boolean; events?: PCEvent[]; setPsu: (watts: number | undefined) => void } {
  const { client } = useActions();
  const pc = useAppSelector((c) => c.pc, same);
  const { recordings } = useData("recordings");
  // Today's log grows as you look; its first read is enough until the page is opened again.
  const days = useMemo(() => weekLogs(recordings, Date.now()).map((r) => r.id).join(), [recordings]);
  const log = useRead<(Recording | null)[]>("tuning-log", !!days && ((id) => Promise.all(days.split(",").map((d) => client.recording(id, d)))), { onChange: false, also: days });
  const eventsRead = useRead<PCEvent[]>("events", (id) => client.events(id), { onChange: false });
  const ramTimings = useTypedTimings(pc), history = useHistory("7d"), { view } = useTests(), { watts, set } = useSupplyWatts();
  const events = readValue(eventsRead) ?? undefined, recs = readValue(log), tests = view && typeof view === "object" ? view.results : undefined;
  const waits = log.state === "reading" || eventsRead.state === "reading" || history === null;

  const mine = answers.get(client)?.get(pc.id);
  const now = [pc, recs, events, history, tests?.length, watts, ramTimings];
  const [, drawn] = useState(0);
  useEffect(() => {
    if (waits || !pc.units || mine?.of.every((x, i) => x === now[i])) return;
    // After the page has drawn: a big log takes about 70 ms.
    const t = setTimeout(() => {
      const input: AdviceInput = { pc, now: Date.now(), events, history: history ?? undefined, tests, volts: client.cardVolts?.(pc.id) ?? undefined, psuWatts: watts, ramTimings, ...(recs?.length ? logOf(recs) : {}) };
      const all = answers.get(client) ?? new Map<string, { of: unknown[]; tuning: Tuning }>();
      answers.set(client, all.set(pc.id, { of: now, tuning: tuningOf(input) }));
      drawn((n) => n + 1);
    }, 0);
    return () => clearTimeout(t);
  }, [waits, ...now]); // eslint-disable-line react-hooks/exhaustive-deps
  // Kept, and Rig reads the old value again: it's something to try once more, not something that's in.
  const runs = useRuns();
  useEffect(() => { for (const r of runs.runs) if (mine && undone(r, mine.tuning.advice)) runs.drop(r.key); }, [mine, runs]);
  return { tuning: mine?.tuning ?? NOTHING, reading: !mine && !!pc.units, events, setPsu: set };
}

/** "2 to try", for the line under a part's name while its Tuning tab is open. */
export function useToTry(part: SheetPart): string | null {
  const { tuning } = useTuning(), runs = useRuns();
  const n = tuning.advice.filter((a) => a.part === part && isChange(a) && !runs.of(keyOf(a))).length;
  return n ? `${n} to try` : null;
}

/** When Windows last started, which says whether a change made before Windows starts can have happened. */
export function useBootedAt(): number | null {
  const { client } = useActions();
  return readValue(useRead<number | null>("booted", client.bootedAt && ((id) => client.bootedAt!(id)), { onChange: false }));
}
