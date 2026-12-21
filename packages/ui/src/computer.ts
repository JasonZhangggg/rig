// Computer use's state for the screens: the mode, the Always allows, the cards waiting and the app Rig is driving.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { ComputerControls, ComputerState, Grant, Mode } from "@rig/core";
import { useActions } from "./state";

export const MODES: { mode: Mode; label: string; line: string }[] = [
  { mode: "ask", label: "Ask every time", line: "Rig checks with you before each step in an app." },
  { mode: "auto", label: "Auto", line: "Safe steps, small changes Rig can undo and your Always allows run on their own. Rig asks for the rest." },
  { mode: "plan", label: "Plan only", line: "Rig looks and suggests, and changes nothing." },
];
export const modeLabel = (m: Mode) => MODES.find((x) => x.mode === m)!.label;

const noSub = () => () => {};

/** The client's computer use controls and their state, or nothing where Rig can't drive apps (the website). */
export function useComputer(): { c: ComputerControls | undefined; s: ComputerState | null } {
  const { client } = useActions();
  const c = client.computer;
  const subscribe = useCallback((f: () => void) => (c ? c.subscribe(f) : noSub()), [c]);
  const get = useCallback(() => c?.state() ?? null, [c]);
  const s = useSyncExternalStore(subscribe, get, get);
  useEffect(() => { void c?.load().catch(() => {}); }, [c]);
  return { c, s };
}

/** A program file's name, from its path, as Rig shows an Always allow's app. */
export const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** What an Always allow lets Rig do without asking, in plain words. */
export function grantWhat(g: Grant): { who: string; does: string } {
  const s = g.scope;
  switch (s.kind) {
    case "app": {
      const does = s.classes.includes("navigate") && s.classes.includes("set") ? "move around and change settings" : s.classes.includes("set") ? "change settings" : "move around";
      return { who: fileName(s.image), does: `Signed by ${s.signer}. Rig can ${does} in it without asking.` };
    }
    case "command": return { who: [s.entry, ...s.fixedArgs].join(" "), does: "Rig can run this command without asking." };
    case "recipe": return { who: s.id, does: "Rig can run this recipe without asking." };
    case "host": return { who: s.host, does: "Rig can download from this site without asking." };
  }
}
