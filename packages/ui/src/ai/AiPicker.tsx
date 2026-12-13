import { useEffect, useRef, useState } from "react";
import { AI_MODES, type AiMode } from "@rig/core";
import { useModal } from "../components/modal";
import { useActions } from "../state";
import { AiChooser, WaySetup } from "./Chooser";
import { useAi, useAiRecheck, usable, type AiState, type AiStore } from "./store";
import { RECOMMENDED, WAYS } from "./ways";
import { useScrollFade } from "../components/scrollFade";

/** Said when the picker closes with no way picked, so "later" says where later is. */
export const LATER = "No problem. Set up Rig's AI any time in Settings, under AI.";
/** Said when the Claude app way is kept before Claude has connected. */
export const WAITING = "Saved. Rig is waiting for your Claude app. Add Rig to it in Settings, under AI.";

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
  const fade = useScrollFade<HTMLDivElement>();
  const { toast } = useActions();
  const box = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  useModal(box, true);
  useAiRecheck(store);
  const live = AI_MODES.filter((m) => state.status[m]?.state !== "unsupported");
  // The way Rig suggests is picked from the start, so the filled radio is what Continue takes.
  const firstLive = live.includes(RECOMMENDED) ? RECOMMENDED : live[0];
  const [picked, setPicked] = useState<AiMode | null>(state.mode ?? firstLive ?? null);
  const [step, setStep] = useState<"pick" | "setup">("pick");
  // Each step starts on its heading, so a screen reader reads where it is first.
  useEffect(() => { head.current?.focus({ preventScroll: true }); }, [step]);
  // A pick that can't run here, as the Claude app way on the website, gives way to the first one that can.
  useEffect(() => { if (picked && !live.includes(picked)) setPicked(firstLive ?? null); }, [picked, firstLive, live.join()]);
  const ok = !!picked && usable(picked, state.status[picked]);
  const fresh = !!picked && picked !== state.mode;
  const connected = state.peers.length > 0;

  // Closing with nothing picked says where to set it up later; changing an existing pick needs no word.
  const close = () => { const none = !state.mode; store.later(); if (none) toast(LATER); };
  const shut = useRef(close);
  shut.current = close;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); shut.current(); } };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [store]);

  const next = () => { const m = picked ?? firstLive; if (!m) return; setPicked(m); setStep("setup"); };
  const use = async () => {
    if (!picked || !ok) return;
    await store.choose(picked);
    toast(picked === "mcp" && !connected ? WAITING : CHOSEN[picked]);
  };
  const leave = <button type="button" className="btn ghost" onClick={close}>{!state.mode ? "Choose later" : fresh ? "Cancel" : "Close"}</button>;
  const way = step === "setup" && picked ? picked : null;
  // The Claude app way can be kept before Claude connects, but its next step is adding Rig to Claude, so that's the dark
  // button and keeping it is a quiet Finish later.
  const waiting = way === "mcp" && !connected;

  return (
    <div className="scrim ai-scrim" ref={box}>
      <div className="sheet ai-sheet" role="dialog" aria-modal="true" aria-label="How should Rig's AI run?" aria-describedby="ai-sub" data-step={way ? "setup" : "pick"}>
        <div className="sheet-head ai-head">
          {/* The second step's heading is the way's own name, so this says what the step is. The first asks its question. */}
          {way && <p className="ai-step">Set up</p>}
          <h2 ref={head} tabIndex={-1} className="plain-h">{way ? WAYS[way].title : "How should Rig's AI run?"}</h2>
          <p id="ai-sub" className="muted">{way ? WAYS[way].line : "Rig's AI answers questions about your PC and suggests fixes. It runs on your own Claude account, never on Rig's. Everything else works without it."}</p>
        </div>
        <div className="ai-sheet-body" ref={fade}>
          {way ? (
            <section className="ai-setup" aria-label={`Set up: ${WAYS[way].title}`}>
              <WaySetup mode={way} store={store} state={state} lead={waiting || !usable(way, state.status[way])} first />
            </section>
          ) : (
            <AiChooser store={store} state={state} picked={picked} onPick={setPicked} label="Ways to run Rig's AI" />
          )}
        </div>
        <div className="sheet-foot ai-foot">
          {way ? <button type="button" className="btn ghost ai-back" onClick={() => setStep("pick")}>Back</button> : leave}
          <span className="ai-foot-gap" />
          {/* "Choose later" beside "Finish later" would read as the same button twice. Back, or Escape, still leaves without a pick. */}
          {way && !(waiting && fresh && !state.mode) && leave}
          {/* One filled button at a time: Continue on the first step; on the second, Use once the way can run. */}
          {!way && firstLive && <button type="button" className="btn primary" onClick={next}>Continue</button>}
          {way && fresh && ok && <button type="button" className={`btn ai-use${waiting ? "" : " primary"}`} onClick={() => void use()}>{waiting ? "Finish later" : WAYS[way].use}</button>}
        </div>
      </div>
    </div>
  );
}
