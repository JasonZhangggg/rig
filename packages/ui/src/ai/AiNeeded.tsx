// Where an AI feature can't run yet: one plain line on why and the one way to fix it, in place of a failed lookup.

import { CopyLine } from "../components/Copy";
import { focusSection } from "../pages/settings/focus";
import { useActions } from "../state";
import { blockOf, useAi, type AiBlock } from "./store";
import { ANSWERING, statusLine, statusNote } from "./ways";

/** Why Rig's AI can't run in the app right now, or null when it can (or when the app has no AI to set up). */
export function useAiBlock(): AiBlock | null {
  const { state } = useAi();
  return blockOf(state);
}

/** Opens Settings at its AI section. */
export function useOpenAiSettings() {
  const { go } = useActions();
  return () => { focusSection("ai"); go("settings"); };
}

/**
 * `what` finishes "Rig needs its AI to …". `ask` is the same request in words for the person's Claude app, offered to
 * copy in MCP mode. `onLeave` runs before the fix takes the person to Settings, to close a sheet.
 */
export function AiNeeded({ block, what, ask, onLeave }: { block: AiBlock; what: string; ask?: string; onLeave?: () => void }) {
  const { store } = useAi();
  const settings = useOpenAiSettings();
  if (block.kind === "mcp") {
    return (
      <div className="ai-needed">
        <p>Rig's AI runs in your Claude app, so ask Claude there to {what}.</p>
        {ask && <CopyLine words text={ask} what="question for Claude" />}
      </div>
    );
  }
  return (
    <div className="ai-needed">
      <p>{block.kind === "unpicked" ? `Rig needs its AI to ${what}, and it isn't set up yet.` : statusLine(block.status)}</p>
      <div className="ai-row">
        {block.kind === "unpicked"
          ? <button type="button" className="btn sm primary" onClick={() => { onLeave?.(); store?.openPicker(); }}>Set up Rig's AI</button>
          : <button type="button" className="btn sm primary" onClick={() => { onLeave?.(); settings(); }}>Fix it in Settings</button>}
      </div>
    </div>
  );
}

/** Which way answers on Ask, as the first words of the line under the message box. They open Settings at AI. */
export function AiWith() {
  const { state } = useAi();
  const settings = useOpenAiSettings();
  if (!state.mode) return null;
  const warn = statusNote(state.status[state.mode])?.tone === "warn";
  return (
    <span className={`ai-with${warn ? " warn" : ""}`}>
      <button type="button" className="linkish" onClick={settings} title="Change how Rig's AI runs">{ANSWERING[state.mode]}</button>.{" "}
    </span>
  );
}
