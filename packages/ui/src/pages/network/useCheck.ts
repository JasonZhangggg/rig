// Rig's connection check from the network page: the router, the internet and website names, asked once when the person
// says so. The last answer stays for as long as the window is open.
import { useCallback, useEffect, useRef, useState } from "react";
import { factOf, type NetworkReading, type UnitFacts } from "@rig/core";
import { reason } from "../../reads";
import { useActions, useAppSelector } from "../../state";

const last = new Map<string, NetworkReading>();

export interface Check {
  /** The last answer, when it was about this adapter. */
  reading?: NetworkReading;
  checking: boolean;
  /** Why there's no answer, in a few words. */
  failed?: string;
  /** Undefined where this adapter isn't connected. */
  run?: () => void;
}
export function useCheck(unit: UnitFacts): Check {
  const { client } = useActions(), pc = useAppSelector((c) => ({ id: c.pc.id, name: c.pc.name }));
  const [reading, setReading] = useState(() => last.get(pc.id)), [checking, setChecking] = useState(false), [failed, setFailed] = useState<string>();
  const runs = useRef(0);
  useEffect(() => { setReading(last.get(pc.id)); setFailed(undefined); setChecking(false); return () => { runs.current++; }; }, [pc.id]);
  const run = useCallback(async () => {
    const n = ++runs.current;
    setChecking(true); setFailed(undefined);
    let got: NetworkReading | undefined, why: string | undefined;
    try {
      const r = await client.checkNetwork?.(pc.id);
      if (r?.kind === "done") got = r.reading; else why = r?.reason === "update" ? `Update Rig on ${pc.name}` : `Runs in the Rig app on ${pc.name}`;
    } catch (e) { why = reason(e); }
    if (got) last.set(pc.id, got);
    if (n !== runs.current) return;
    setChecking(false); setFailed(why);
    if (got) setReading(got);
  }, [client, pc.id, pc.name]);
  const name = factOf(unit, "network.name");
  return { reading: reading && (!reading.adapter || reading.adapter.name === name) ? reading : undefined, checking, failed, ...(factOf(unit, "network.state") === false ? {} : { run: () => void run() }) };
}
