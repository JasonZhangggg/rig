// Ask, when Rig's AI runs in the person's own Claude app (MCP): they ask Claude there, and this page shows whether
// Claude is connected, what it did with Rig's tools, and each change it proposed, approved here like any of Rig's own.

import { useCallback, useState } from "react";
import type { McpActivity } from "@rig/core";
import { useOpenAiSettings } from "../../ai/AiNeeded";
import { ConnectionLine, McpSnippets } from "../../ai/Chooser";
import { useAi } from "../../ai/store";
import { VisualCard } from "./visuals/VisualCard";
import { appName } from "../../ai/ways";
import { CopyButton, CopyLine } from "../../components/Copy";
import { dateText } from "../../dateText";
import { PageRow, PageRows, PageSection } from "../../components/PageList";
import { useData, useStillPC } from "../../state";
import { PastChats, RecentChats } from "./PastChats";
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
  const { chats } = useData("chats");
  const [past, setPast] = useState(false);
  const closePast = useCallback(() => setPast(false), []);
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
        <PageSection id="ac-conn" title="Add Rig to your Claude app">
          <div className="ac-card"><McpSnippets store={store} lead /></div>
        </PageSection>
      )}

      {held && (
        <PageSection id="ac-held" title="Ask Claude this" end={<button type="button" className="f-link" onClick={() => store?.dropHeld()}>Done</button>}>
          <div className="ac-card"><CopyLine words text={held} what="your question" /></div>
        </PageSection>
      )}

      <DrivingBar />
      <ComputerCards />

      <PageSection id="ac-feed" title="What Claude did">
        {state.activity.length
          ? <ol className="lr-rows" aria-live="polite">{state.activity.map((a) => <FeedItem key={a.id} a={a} />)}</ol>
          : <p className="ac-card muted">Nothing yet. When Claude uses Rig's tools, each thing it does shows here.</p>}
      </PageSection>

      <PageSection id="ac-try" title="Try asking Claude">
        <PageRows label="Questions to copy">
          {examples(pc.name).map((q) => <PageRow key={q} title={<span className="ac-try">{q}</span>} action={<CopyButton text={q} what={`question: ${q}`} />} />)}
        </PageRows>
      </PageSection>

      {/* Chats from when Rig answered here itself can still be read. */}
      {chats.length > 0 && <RecentChats onAll={() => setPast(true)} />}
      {past && <PastChats onClose={closePast} />}
    </div>
  );
}

function FeedItem({ a }: { a: McpActivity }) {
  const { claude } = useData("claude");
  return (
    <li className="ac-item">
      <div className="ac-line">
        <span className="ac-text">{a.text}</span>
        <time className="ac-time" dateTime={a.at}>{appName(a.app)} at {dateText(new Date(a.at), { hour: "numeric", minute: "2-digit" })}</time>
      </div>
      {a.steps && <ol className="steps">{a.steps.map((s) => <li key={s}>{s}</li>)}</ol>}
      {a.visual && <VisualCard visual={a.visual} />}
      {a.error && <p className="callout warn">{a.error}</p>}
      {a.proposal && <div className="ac-inner"><ProposalCard p={claude[a.proposal.id] ?? a.proposal} /></div>}
      {a.test && <div className="ac-inner"><TestCard req={a.test} /></div>}
    </li>
  );
}
