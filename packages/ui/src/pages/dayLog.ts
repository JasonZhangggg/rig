// The last days of the background log, for what a part's page says of how it usually runs.
import { useMemo } from "react";
import type { Recording } from "@rig/core";
import { useRead, readValue } from "../reads";
import { useActions, useData } from "../state";

/** Days read. Each keeps 360 readings. */
export const LOG_DAYS = 3;

/** Oldest first. Null until read, or with no log on this PC. */
export function useDayLog(): Recording[] | null {
  const { client } = useActions();
  const { recordings } = useData("recordings");
  const key = useMemo(() => recordings.filter((r) => r.id.startsWith("bg-d-")).sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0)).slice(0, LOG_DAYS).map((r) => r.id).reverse().join(), [recordings]);
  return readValue(useRead("day-log", !!key && ((pc) => Promise.all(key.split(",").map((id) => client.recording(pc, id))).then((all) => all.flatMap((r) => r ?? []))), { onChange: false, also: key }));
}
