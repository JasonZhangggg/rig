import type { PCEvent } from "@rig/core";
import { readValue, useRead, type Read } from "../reads";
import { useActions, useData, useUI } from "../state";
import { Detail } from "./logs/Detail";

/**
 * The PC's events from the Windows event log, for whichever view needs them. With `everyMs`, read again that often while
 * the view is open and in view.
 */
export function useEventsRead(everyMs?: number): Read<PCEvent[]> {
  const { client } = useActions();
  return useRead<PCEvent[]>("events", (id) => client.events(id), { onChange: false, everyMs });
}

const NONE: PCEvent[] = [];
/** The PC's events from the Windows event log: null until read, empty when there are none or they couldn't be read (useEventsRead tells the two apart). */
export function useEvents(everyMs?: number): PCEvent[] | null {
  const read = useEventsRead(everyMs);
  return read.state === "failed" ? NONE : readValue(read);
}

/** A log opened from Logs, shown in place of the page. */
export function useOpenLog() {
  const { openRecording } = useActions();
  const ui = useUI();
  const data = useData("recordings");
  const open = data.recordings.find((r) => r.id === ui.recordingId);
  return open ? <Detail info={open} onBack={() => openRecording(null)} /> : null;
}
