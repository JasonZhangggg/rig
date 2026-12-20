// Ask, when Rig's AI runs in the person's own Claude app (MCP): they ask Claude there, and this page shows whether
// Claude is connected, what it did with Rig's tools, and each change it proposed, approved here like any of Rig's own.

import type { McpActivity } from "@rig/core";
import { useOpenAiSettings } from "../../ai/AiNeeded";
import { ConnectionLine, McpSnippets } from "../../ai/Chooser";
import { useAi } from "../../ai/store";
import { appName } from "../../ai/ways";
import { CopyButton, CopyLine } from "../../components/Copy";
import { dateText } from "../../dateText";
import { useData, useStillPC } from "../../state";
import { ProposalCard } from "./ProposalCard";
import { ComputerCards, DrivingBar } from "./PermissionCard";
import { TestCard } from "./TestCard";

const examples = (name: string) => [
  `Use Rig to check why ${name} is loud.`,
  `Use Rig to see whether ${name} can run Cyberpunk 2077.`,
  `Use Rig to find my motherboard's manual and show me where the fan headers are.`,
  `Use Rig to make ${name} start up faster.`,
];

export function AskInClaude() {
  const { store, state } = useAi();
  const settings = useOpenAiSettings();
  const pc = useStillPC();
  const connected = state.peers.length > 0;
  const held = state.held;
  return (
    <div className="page ask-claude">
      <div className="ac-head">
        <div className="page-head">
          <div>
            <h1>Ask in Claude</h1>
            <p className="sub">Ask Claude about {pc.name} in your Claude app. What it does shows here, and every change waits for your yes.</p>
          </div>
        </div>
        <div className="ac-side">
          <ConnectionLine peers={state.peers} />
          <button type="button" className="f-link" onClick={settings}>AI settings</button>
        </div>
      </div>

      {!connected && store && (
        <section className="card ac-section" aria-labelledby="ac-conn">
          <div className="card-head"><h2 id="ac-conn">Add Rig to your Claude app</h2></div>
          <McpSnippets store={store} />
        </section>
      )}

      {held && (
        <section className="card ac-section" aria-labelledby="ac-held">
          <div className="card-head"><h2 id="ac-held">Ask Claude this</h2><button type="button" className="f-link" onClick={() => store?.dropHeld()}>Done</button></div>
          <CopyLine words text={held} what="your question" />
        </section>
      )}

      <DrivingBar />
      <ComputerCards />

      <section className="card ac-section" aria-labelledby="ac-feed">
        <div className="card-head"><h2 id="ac-feed">What Claude did</h2></div>
        {state.activity.length
          ? <ol className="ac-feed" aria-live="polite">{state.activity.map((a) => <FeedItem key={a.id} a={a} />)}</ol>
          : <p className="muted ac-empty">Nothing yet. When Claude uses Rig's tools, each thing it does shows here.</p>}
      </section>

      <section className="card ac-section" aria-labelledby="ac-try">
        <div className="card-head"><h2 id="ac-try">Try asking Claude</h2></div>
        <ul className="rows ac-examples">
          {examples(pc.name).map((q) => (
            <li className="row" key={q}>
              <div className="row-main"><span className="row-body">{q}</span></div>
              <div className="row-acts"><CopyButton text={q} what={`question: ${q}`} /></div>
            </li>
          ))}
        </ul>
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
        <time className="ac-time" dateTime={a.at}>{appName(a.app)} at {dateText(new Date(a.at), { hour: "numeric", minute: "2-digit" })}</time>
      </div>
      {a.steps && <ol className="steps">{a.steps.map((s) => <li key={s}>{s}</li>)}</ol>}
      {a.error && <p className="callout warn">{a.error}</p>}
      {a.proposal && <div className="ac-card"><ProposalCard p={claude[a.proposal.id] ?? a.proposal} /></div>}
      {a.test && <div className="ac-card"><TestCard req={a.test} /></div>}
    </li>
  );
}
