import { useCallback, useEffect, useState } from "react";
import type { PCEvent } from "@rig/core";
import { useActions, useData, useStillPC, useUI } from "../state";
import { Detail } from "./logs/Detail";
import { whileShown } from "../whileShown";

/** The PC's events from the Windows event log, and whether they could be read, with a way to try again. */
export interface EventsRead { events: PCEvent[] | null; failed: boolean; retry: () => void }

/**
 * The PC's events from the Windows event log, for whichever view needs them. With `everyMs`, read again that often while
 * the view is open and in view. A first read that fails says so, so it isn't taken for a quiet month.
 */
export function useEventsRead(everyMs?: number): EventsRead {
  const { client } = useActions();
  const pc = useStillPC();
  const [events, setEvents] = useState<PCEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setEvents(null);
    setFailed(false);
    // A read that fails after the first keeps what's on screen.
    const read = (first: boolean) => client.events(pc.id)
      .then((e) => { if (live) { setEvents(e); setFailed(false); } })
      .catch(() => { if (live && first) { setEvents([]); setFailed(true); } });
    void read(true);
    const stop = everyMs ? whileShown(() => void read(false), everyMs) : undefined;
    return () => { live = false; stop?.(); };
  }, [client, pc.id, everyMs, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { events, failed, retry };
}

/** The PC's events from the Windows event log: empty when there are none or they couldn't be read (useEventsRead tells the two apart). */
export function useEvents(everyMs?: number): PCEvent[] | null {
  return useEventsRead(everyMs).events;
}

/** A log opened from Logs, shown in place of the page. */
export function useOpenLog() {
  const { openRecording } = useActions();
  const ui = useUI();
  const data = useData("recordings");
  const open = data.recordings.find((r) => r.id === ui.recordingId);
  return open ? <Detail info={open} onBack={() => openRecording(null)} /> : null;
}
