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
 * Home's head: a greeting, how the PC is doing under it, and the quick check for a PC that feels slow or loud. The
 * score, what needs a look and the readings are the widgets' to show.
 */
export function HomeTitle() {
  const { pc, client, data, set } = useApp();
  const { lead, rest } = useVerdict();
  const name = client.kind === "demo" ? null : firstName(data.account?.name);
  return (
    <div className={`f-title${pc.online ? "" : " off"}`}>
      <h1>{name ? `${greeting()}, ${name}` : greeting()}</h1>
      <p className="f-verdict">{lead}. {rest}.</p>
      <button type="button" className="f-link f-check" onClick={() => set({ slowLoud: true })}><span>Slow or loud?</span> <b>Check now</b></button>
    </div>
  );
}
