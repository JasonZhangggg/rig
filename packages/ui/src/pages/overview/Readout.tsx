import { seenLabel } from "@rig/core";
import { useApp } from "../../state";
import { firstName, greeting } from "../shared";
import { scored, useHomeIssues } from "./widgets";

/** How the PC is doing, in two short sentences: its state, then how many things need a look. */
export function useVerdict() {
  const { pc } = useApp();
  const { open } = useHomeIssues();
  const known = scored(pc);
  const lead = !pc.online ? `${pc.name} is offline`
    : !known ? `Rig is getting to know ${pc.name}`
    : pc.health < 75 ? `${pc.name} isn't at its best`
    : `${pc.name} is running well`;
  const rest = !pc.online ? seenLabel(pc)
    : open.length === 0 ? "Nothing needs a look"
    : open.length === 1 ? "One thing needs a look"
    : `${open.length} things need a look`;
  return { lead, rest };
}

/**
 * The left of Home's bar: a greeting, and how the PC is doing under it. The quick check and the other actions sit at the
 * bar's right; the score, what needs a look and the readings are the widgets' to show.
 */
export function HomeTitle() {
  const { pc, client, data } = useApp();
  const { lead, rest } = useVerdict();
  const name = client.kind === "demo" ? null : firstName(data.account?.name);
  return (
    <div className={`f-title${pc.online ? "" : " off"}`}>
      <h1>{name ? `${greeting()}, ${name}` : greeting()}</h1>
      <p className="f-verdict">{lead}. {rest}.</p>
    </div>
  );
}
