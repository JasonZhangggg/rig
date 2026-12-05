import { useEffect, useRef, useState } from "react";
import { AI_MODES, type AiMode } from "@rig/core";
import { useModal } from "../components/modal";
import { useActions } from "../state";
import { AiChooser } from "./Chooser";
import { useAi, useAiRecheck, usable, type AiState, type AiStore } from "./store";
import { RECOMMENDED, WAYS } from "./ways";

/** Said once a way is picked. */
export const CHOSEN: Record<AiMode, string> = {
  mcp: "Rig's AI runs in your Claude app now. Ask there, and approve changes here.",
  "claude-code": "Rig's AI runs with Claude Code now.",
  "api-key": "Rig's AI runs with your API key now.",
};

/**
 * "How should Rig's AI run?", over the app the first time it opens, again from any AI feature until a way is
 * picked, and from Settings to change it. Choose later keeps everything else in Rig working.
 */
export function AiPicker() {
  const { store, state } = useAi();
  return store && state.picker ? <OpenPicker store={store} state={state} /> : null;
}

function OpenPicker({ store, state }: { store: AiStore; state: AiState }) {
  const { toast } = useActions();
  const box = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  useModal(box, true);
  // Focus starts on the question, so a screen reader reads it first and no way looks picked.
  useEffect(() => { head.current?.focus({ preventScroll: true }); }, []);
  useAiRecheck(store);
  const [picked, setPicked] = useState<AiMode | null>(state.mode ?? null);
  // Where only one way runs, as on the website, it's already the pick: its setup is open, with nothing to choose first.
  const live = AI_MODES.filter((m) => state.status[m]?.state !== "unsupported");
  const all = AI_MODES.every((m) => state.status[m]);
  useEffect(() => { if (all && live.length === 1) setPicked((p) => p ?? live[0]); }, [all, live.length, live[0]]);
  const ok = !!picked && usable(picked, state.status[picked]);
  const fresh = !!picked && picked !== state.mode;

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); store.later(); } };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [store]);

  // Nothing picked yet: Continue picks the way Rig suggests and opens its setup.
  const firstLive = live.includes(RECOMMENDED) ? RECOMMENDED : live[0];
  const go = () => setPicked(firstLive ?? null);
  const use = async () => {
    if (!picked || !ok) return;
    await store.choose(picked);
    toast(CHOSEN[picked]);
  };

  return (
    <div className="scrim ai-scrim" ref={box}>
      <div className="sheet ai-sheet" role="dialog" aria-modal="true" aria-labelledby="ai-title" aria-describedby="ai-sub">
        <div className="sheet-head">
          <h2 id="ai-title" ref={head} tabIndex={-1} className="plain-h">How should Rig's AI run?</h2>
          <p id="ai-sub" className="muted">{state.mode ? "On your own Claude, never on Rig's." : "On your own Claude, never on Rig's. You can change this in Settings."}</p>
        </div>
        <div className="ai-sheet-body">
          <AiChooser store={store} state={state} picked={picked} onPick={setPicked} label="Ways to run Rig's AI" />
        </div>
        <div className="sheet-foot ai-foot">
          <button type="button" className="btn ghost" onClick={() => store.later()}>{!state.mode ? "Choose later" : fresh ? "Cancel" : "Close"}</button>
          {/* One filled button at a time: Continue until a way is picked, then the picked way's setup holds the next
              step, and once it can run, Use it. */}
          {!picked && firstLive && <button type="button" className="btn primary" onClick={go}>Continue</button>}
          {fresh && ok && <button type="button" className="btn primary ai-use" onClick={() => void use()}>{WAYS[picked].use}</button>}
        </div>
      </div>
    </div>
  );
}
