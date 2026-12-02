import { useEffect, useRef, useState } from "react";
import type { AiMode } from "@rig/core";
import { useModal } from "../components/modal";
import { useActions } from "../state";
import { AiChooser } from "./Chooser";
import { useAi, useAiRecheck, usable, type AiState, type AiStore } from "./store";
import { WAYS } from "./ways";

/** What a way still needs before it can be picked, under the button that picks it. */
const NEEDS: Record<AiMode, string> = {
  mcp: "",
  "claude-code": "Install and sign in to Claude Code first.",
  "api-key": "Check your key first.",
};

/** Said once a way is picked. */
export const CHOSEN: Record<AiMode, string> = {
  mcp: "Rig's AI runs in your Claude app now. Ask there, and approve changes here.",
  "claude-code": "Rig's AI runs with Claude Code now.",
  "api-key": "Rig's AI runs with your API key now.",
};

/**
 * "How should Rig's AI run?", over the app the first time it opens, and again from any AI feature until a way is
 * picked. Choose later keeps everything else in Rig working.
 */
export function AiPicker() {
  const { store, state } = useAi();
  return store && state.picker ? <OpenPicker store={store} state={state} /> : null;
}

function OpenPicker({ store, state }: { store: AiStore; state: AiState }) {
  const { toast } = useActions();
  const box = useRef<HTMLDivElement>(null);
  useModal(box, true);
  useAiRecheck(store);
  const [picked, setPicked] = useState<AiMode | null>(state.mode ?? null);
  const ok = !!picked && usable(picked, state.status[picked]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); store.later(); } };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [store]);

  const use = async () => {
    if (!picked || !ok) return;
    await store.choose(picked);
    toast(CHOSEN[picked]);
  };

  return (
    <div className="scrim ai-scrim" ref={box}>
      <div className="sheet ai-sheet" role="dialog" aria-modal="true" aria-labelledby="ai-title" aria-describedby="ai-sub">
        <div className="sheet-head">
          <span className="label">Rig's AI</span>
          <h2 id="ai-title" className="plain-h">How should Rig's AI run?</h2>
          <p id="ai-sub" className="muted">Rig uses Claude to answer your questions, find manuals and check games. It runs on your own Claude, never on Rig's. You can change this in Settings.</p>
        </div>
        <div className="ai-sheet-body">
          <AiChooser store={store} state={state} picked={picked} onPick={setPicked} label="Ways to run Rig's AI" />
        </div>
        <div className="sheet-foot ai-foot">
          {picked && !ok && <span className="ai-foot-hint">{NEEDS[picked]}</span>}
          <button type="button" className="btn ghost" onClick={() => store.later()}>Choose later</button>
          <button type="button" className="btn primary" aria-disabled={!ok} onClick={() => void use()}>{picked ? WAYS[picked].use : "Pick a way"}</button>
        </div>
      </div>
    </div>
  );
}
