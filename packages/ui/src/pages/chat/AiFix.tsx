import type { AiStatus } from "@rig/core";
import { ApiKeySetup, ClaudeCodeSetup } from "../../ai/Chooser";
import { useOpenAiSettings } from "../../ai/AiNeeded";
import { useAi, useAiRecheck } from "../../ai/store";
import { statusLine } from "../../ai/ways";

/** The fix, said as what it gets the person. */
function heading(s: AiStatus): string {
  if (s.mode === "api-key") return s.state === "no-key" ? "Add your API key, and Rig can answer" : s.state === "bad-key" ? "Anthropic didn't accept your API key" : "Rig couldn't check your API key";
  if (s.mode === "claude-code") return s.state === "signed-out" ? "Sign in to Claude Code, and Rig can answer" : s.state === "missing" ? "Install Claude Code, and Rig can answer" : "Claude Code isn't ready";
  return statusLine(s);
}

/**
 * Over the message box on Ask, while Rig's AI can't answer: the fix itself, right here, so a question never goes out
 * only to fail. A question asked meanwhile waits in the box.
 */
export function AiFix() {
  const { store, state } = useAi();
  const settings = useOpenAiSettings();
  const block = store ? store.askBlock(state) : null;
  useAiRecheck(store, block?.kind === "not-ready" ? block.status.mode : null);
  if (!store || !block || block.kind === "mcp") return null;
  const s = block.kind === "not-ready" ? block.status : null;
  return (
    <section className="ai-fix" aria-labelledby="ai-fix-h">
      <h2 id="ai-fix-h" className="ai-fix-h">{s ? heading(s) : "Pick how Rig's AI runs, and Rig can answer"}</h2>
      {!s ? (
        <>
          <p className="muted">In your Claude app, with Claude Code, or with your own Anthropic API key. Everything else in Rig works meanwhile.</p>
          <div className="ai-row"><button type="button" className="btn sm primary" onClick={() => store.openPicker()}>Choose how it runs</button></div>
        </>
      ) : s.mode === "api-key" ? <ApiKeySetup store={store} state={state} lead />
        : s.mode === "claude-code" && s.state !== "unsupported" ? <ClaudeCodeSetup store={store} state={state} lead />
        : <div className="ai-row"><button type="button" className="f-link" onClick={settings}>Open AI settings</button></div>}
      {state.held && <p className="faint">Your question waits below and goes out once this is set.</p>}
    </section>
  );
}
