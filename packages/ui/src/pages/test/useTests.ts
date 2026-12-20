import { useCallback, useEffect, useState } from "react";
import type { TestRequest, TestView, TestsOff } from "@rig/core";
import { useActions, useAppSelector } from "../../state";

/**
 * The PC's tests as the client keeps them: the one running, the results, or why tests can't run from here. `start`
 * and `stop` are only ever called from a press of the person's own; what a start can't do comes back as `error`.
 */
export function useTests() {
  const { client } = useActions();
  const pcId = useAppSelector((c) => c.pc.id);
  const [view, setView] = useState<TestView | TestsOff | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setView(null);
    if (!client.watchTests) { setView("elsewhere"); return; }
    return client.watchTests(pcId, setView);
  }, [client, pcId]);
  const start = useCallback(async (req: TestRequest) => {
    setError(null);
    try { await client.startTest!(pcId, req); } catch (e) { setError(e instanceof Error ? e.message : "The test couldn't start. Try again."); }
  }, [client, pcId]);
  const stop = useCallback(() => client.stopTest?.(pcId).catch(() => {}), [client, pcId]);
  return { view, error: error ?? (typeof view === "object" && view?.error) ?? null, start, stop };
}
