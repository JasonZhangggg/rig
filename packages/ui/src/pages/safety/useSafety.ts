import { useCallback, useSyncExternalStore } from "react";
import { safetyView, type CheckupView, type SafetyView } from "@rig/core";
import { readValue, useRead, type Read } from "../../reads";
import { useActions, useAppSelector } from "../../state";
import { useHere } from "../logs/Recorder";

/** The check-up: Defender, what starts by itself, browser extensions, the hosts file, camera and microphone. Off where it can't be read. */
export function useCheckup(): Read<CheckupView> {
  const { client } = useActions();
  const here = useHere();
  return useRead<CheckupView>("securityCheckup", here && client.securityCheckup && ((id) => client.securityCheckup!(id)));
}

const same = (a: SafetyView, b: SafetyView) => JSON.stringify(a) === JSON.stringify(b);

/** What the Safety tab says, for the tab and for Home's widget: one list, so the two count the same. */
export function useSafety(): { view: SafetyView; checkup: Read<CheckupView> } {
  const checkup = useCheckup();
  const v = readValue(checkup);
  const [backedUpElsewhere] = useBackedUpElsewhere(useAppSelector((c) => c.pc.id, Object.is));
  // Made anew only when what it says changes: the drives behind it change with every reading.
  const view = useAppSelector((c) => safetyView(c.pc.security, c.pc.drives, v ?? (checkup.state === "off" ? "off" : checkup.state === "failed" ? "failed" : "reading"), { kind: c.pc.kind, backedUpElsewhere, lateCheckFailed: checkup.state === "read" && !!checkup.failed }), same);
  return { view, checkup };
}

const KEY = "rig.backedUpElsewhere";
const heard = new Set<() => void>();
const subscribe = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };
const read = (): string[] => { try { const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; } };

/** The person said something Rig can't see backs this PC up. Kept on this device. */
export function useBackedUpElsewhere(pcId: string): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, () => read().includes(pcId), () => false);
  return [on, useCallback((next) => {
    try { localStorage.setItem(KEY, JSON.stringify([...read().filter((x) => x !== pcId), ...(next ? [pcId] : [])])); } catch { /* full or blocked: it asks again next time */ }
    heard.forEach((f) => f());
  }, [pcId])];
}
