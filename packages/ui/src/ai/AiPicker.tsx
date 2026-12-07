import { useEffect, useRef, useState } from "react";
import { AI_MODES, type AiMode } from "@rig/core";
import { useModal } from "../components/modal";
import { useActions } from "../state";
import { AiChooser, WaySetup } from "./Chooser";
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
 * picked, and from Settings to change it. Two steps: pick a way, then Continue to that way's own setup, with Back to
 * pick again. Choose later keeps everything else in Rig working.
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
  useAiRecheck(store);
  const [picked, setPicked] = useState<AiMode | null>(state.mode ?? null);
  const [step, setStep] = useState<"pick" | "setup">("pick");
  // Each step starts on its heading, so a screen reader reads where it is first.
  useEffect(() => { head.current?.focus({ preventScroll: true }); }, [step]);
  // Where only one way runs, as on the website, it's already the pick.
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

  // Nothing picked yet: Continue takes the way Rig suggests.
  const firstLive = live.includes(RECOMMENDED) ? RECOMMENDED : live[0];
  const next = () => { const m = picked ?? firstLive; if (!m) return; setPicked(m); setStep("setup"); };
  const use = async () => {
    if (!picked || !ok) return;
    await store.choose(picked);
    toast(CHOSEN[picked]);
  };
  const leave = <button type="button" className="btn ghost" onClick={() => store.later()}>{!state.mode ? "Choose later" : fresh ? "Cancel" : "Close"}</button>;
  const way = step === "setup" && picked ? picked : null;

  return (
    <div className="scrim ai-scrim" ref={box}>
      <div className="sheet ai-sheet" role="dialog" aria-modal="true" aria-label="How should Rig's AI run?" aria-describedby="ai-sub" data-step={way ? "setup" : "pick"}>
        <div className="sheet-head ai-head">
          <p className="ai-step">Step {way ? 2 : 1} of 2</p>
          <h2 ref={head} tabIndex={-1} className="plain-h">{way ? WAYS[way].title : "How should Rig's AI run?"}</h2>
          <p id="ai-sub" className="muted">{way ? WAYS[way].line : "Pick one, then Continue to set it up. It runs on your own Claude, never on Rig's."}</p>
        </div>
        <div className="ai-sheet-body">
          {way ? (
            <section className="ai-setup" aria-label={`Set up: ${WAYS[way].title}`}>
              <WaySetup mode={way} store={store} state={state} lead={!usable(way, state.status[way])} first />
            </section>
          ) : (
            <AiChooser store={store} state={state} picked={picked} onPick={setPicked} label="Ways to run Rig's AI" />
          )}
        </div>
        <div className="sheet-foot ai-foot">
          {way ? <button type="button" className="btn ghost ai-back" onClick={() => setStep("pick")}>Back</button> : leave}
          <span className="ai-foot-gap" />
          {way && leave}
          {/* One filled button at a time: Continue on the first step; on the second, Use once the way can run. */}
          {!way && firstLive && <button type="button" className="btn primary" onClick={next}>Continue</button>}
          {way && fresh && ok && <button type="button" className="btn primary ai-use" onClick={() => void use()}>{WAYS[way].use}</button>}
        </div>
      </div>
    </div>
  );
}
