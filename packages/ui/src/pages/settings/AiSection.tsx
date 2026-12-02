import { useEffect, useState } from "react";
import type { AiMode } from "@rig/core";
import { useActions } from "../../state";
import { CHOSEN } from "../../ai/AiPicker";
import { AiChooser } from "../../ai/Chooser";
import { useAi, useAiRecheck, usable } from "../../ai/store";
import { AI_USES, WAYS, statusChip, statusLine } from "../../ai/ways";
import { SettingRow } from "./parts";

const RUNS: Record<AiMode, string> = { mcp: "Runs in your Claude app", "claude-code": "Runs with Claude Code", "api-key": "Runs with your API key" };

/** How Rig's AI runs on this device: the way in use and how it stands, switching to another, and managing each. */
export function AiSection() {
  const { toast } = useActions();
  const { store, state } = useAi();
  useAiRecheck(store);
  const [picked, setPicked] = useState<AiMode | null>(state.mode ?? null);
  // The pick is read from the device after the page draws.
  useEffect(() => { if (state.mode !== undefined) setPicked((p) => p ?? state.mode ?? null); }, [state.mode]);
  if (!store) return null;
  const mode = state.mode;
  const now = mode ? state.status[mode] : undefined;
  const chip = now ? statusChip(now) : null;
  const switching = !!picked && picked !== mode;
  const ok = !!picked && usable(picked, state.status[picked]);
  const use = async () => {
    if (!picked || !ok) return;
    await store.choose(picked);
    toast(CHOSEN[picked]);
  };
  return (
    <>
      <SettingRow id="ai-now" title={mode ? RUNS[mode] : "Not chosen yet"}
        body={mode ? (now ? statusLine(now) : "Checking…") : "Pick a way below. Until then, Rig works as usual and its AI features say how to set it up."}>
        {chip && <span className={`chip ${chip.tone}`}>{chip.text}</span>}
      </SettingRow>
      <div className="set-block ai-set">
        <AiChooser store={store} state={state} picked={picked} onPick={setPicked} label="Ways to run Rig's AI" />
        {switching && (
          <div className="ai-row ai-switch">
            <button type="button" className="btn sm primary" aria-disabled={!ok} onClick={() => void use()}>{WAYS[picked].use}</button>
            {!ok && <span className="ai-foot-hint">{picked === "api-key" ? "Check your key first." : "Install and sign in to Claude Code first."}</span>}
          </div>
        )}
      </div>
      <div className="set-block">
        <b className="ai-uses-h">What runs on your AI</b>
        <ul className="ai-uses">{AI_USES.map((u) => <li key={u}>{u}</li>)}</ul>
        <p className="faint">Everything else in Rig works without it. Every change still waits for your yes here, whichever way you pick.</p>
      </div>
    </>
  );
}
