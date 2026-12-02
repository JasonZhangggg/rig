// Ask, when Rig's AI runs in the person's own Claude app (MCP): they ask Claude there, and this page shows whether
// Claude is connected, what it did with Rig's tools, and each change it proposed, approved here like any of Rig's own.

import type { McpActivity } from "@rig/core";
import { AiWith } from "../../ai/AiNeeded";
import { ConnectionLine, McpSnippets } from "../../ai/Chooser";
import { useAi } from "../../ai/store";
import { appName } from "../../ai/ways";
import { CopyLine } from "../../components/Copy";
import { dateText } from "../../dateText";
import { useData, useStillPC } from "../../state";
import { ProposalCard } from "./ProposalCard";

const examples = (name: string) => [
  `Use Rig to check why ${name} is loud.`,
  `Use Rig to see whether ${name} can run Cyberpunk 2077.`,
  `Use Rig to find my motherboard's manual and show me where the fan headers are.`,
  `Use Rig to make ${name} start up faster.`,
];

export function AskInClaude() {
  const { store, state } = useAi();
  const pc = useStillPC();
  const connected = state.peers.length > 0;
  const held = state.held;
  return (
    <div className="page ask-claude">
      <div className="page-head">
        <div>
          <h1>Ask in Claude</h1>
          <p className="sub">Rig's tools are in your Claude app. Ask Claude about {pc.name} there. What it does shows here, and every change waits for your yes.</p>
        </div>
        <AiWith />
      </div>

      <section className="card ac-section" aria-labelledby="ac-conn">
        <div className="card-head"><h2 id="ac-conn">Your Claude app</h2></div>
        <ConnectionLine peers={state.peers} />
        {!connected && store && <div className="ac-setup"><McpSnippets store={store} /></div>}
      </section>

      {held && (
        <section className="card ac-section" aria-labelledby="ac-held">
          <div className="card-head"><h2 id="ac-held">Ask Claude this</h2><button type="button" className="btn ghost sm" onClick={() => store?.dropHeld()}>Done</button></div>
          <CopyLine text={held} what="your question" />
        </section>
      )}

      <section className="card ac-section" aria-labelledby="ac-feed">
        <div className="card-head"><h2 id="ac-feed">What Claude did</h2></div>
        {state.activity.length
          ? <ol className="ac-feed" aria-live="polite">{state.activity.map((a) => <FeedItem key={a.id} a={a} />)}</ol>
          : <p className="muted ac-empty">Nothing yet. When Claude uses Rig's tools, each thing it does shows here.</p>}
      </section>

      <section className="card ac-section" aria-labelledby="ac-try">
        <div className="card-head"><h2 id="ac-try">Try asking Claude</h2></div>
        <ul className="ac-examples">{examples(pc.name).map((q) => <li key={q}><CopyLine text={q} what="question for Claude" /></li>)}</ul>
      </section>
    </div>
  );
}

function FeedItem({ a }: { a: McpActivity }) {
  const { claude } = useData("claude");
  return (
    <li className={`ac-item${a.error ? " refused" : ""}`}>
      <div className="ac-line">
        <span className="ac-mark" aria-hidden="true" />
        <span className="ac-text">{a.text}</span>
        <time className="ac-time" dateTime={a.at}>{appName(a.app)} · {dateText(new Date(a.at), { hour: "numeric", minute: "2-digit" })}</time>
      </div>
      {a.steps && <ol className="steps">{a.steps.map((s) => <li key={s}>{s}</li>)}</ol>}
      {a.error && <p className="callout warn">{a.error}</p>}
      {a.proposal && <div className="ac-card"><ProposalCard p={claude[a.proposal.id] ?? a.proposal} /></div>}
    </li>
  );
}
