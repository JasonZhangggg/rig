import { pausedLabel, seenLabel } from "@rig/core";
import { hotAtLast } from "../../heatWords";
import { useApp, useTemp, useTempText } from "../../state";
import { openDetail } from "../../components/DetailSheet";
import { FINDING, firstName, greeting } from "../shared";
import { scored, useHomeIssues } from "./widgets";

/**
 * How the PC is doing, in two short sentences: its state, then what needs a look. A part at its limit or anything else
 * that's a problem leads, so the first sentence never says "running well" beside a red mark in Things to look at.
 */
export function useVerdict() {
  const { pc } = useApp();
  const { open } = useHomeIssues();
  const inUnit = useTempText();
  const temp = useTemp();
  const known = scored(pc);
  const bad = open.filter((i) => i.severity === "bad");
  const more = open.length - 1;
  // With no readings coming in, how it's doing now isn't known, so that leads; after a problem that doesn't need them, it closes.
  const paused = pausedLabel(pc);
  // A PC that got hot and then went quiet is the one worth walking over to.
  const hot = paused ? hotAtLast(pc) : undefined;
  const lead = !pc.online ? `${pc.name} is offline`
    : bad.length ? `${pc.name} needs a look`
    : paused ? paused
    : !known ? `Rig is getting to know ${pc.name}`
    : pc.health < 75 ? `${pc.name} isn't at its best`
    : `${pc.name} is running well`;
  const rest = !pc.online ? seenLabel(pc)
    // The worst one by name, since that's what the person came to find out; the list says the rest.
    : bad.length ? `${inUnit(open[0].title)}${more ? `. ${more === 1 ? "One more thing needs" : `${more} more things need`} a look` : ""}${paused ? `. ${paused}` : ""}`
    : open.length === 0 ? (hot ? `${hot.type} was at ${temp(hot.temp!)} at the last reading` : paused ? "Nothing else needs a look" : "Nothing needs a look")
    : open.length === 1 ? "One thing needs a look"
    : `${open.length} things need a look`;
  return { lead, rest, look: open.length > 0 };
}

/**
 * The left of Home's bar: a greeting, and how the PC is doing under it. The quick check and the other actions sit at the
 * bar's right; the score, what needs a look and the readings are the widgets' to show.
 */
export function HomeTitle({ verdict }: { /** Things to look at isn't on Home, so what it would say is said here. */ verdict: boolean }) {
  const { pc, client, data } = useApp();
  const { lead, rest, look } = useVerdict();
  // What Things to look at can't say: the PC is off, its readings stopped, or Rig hasn't checked it yet.
  const says = verdict || !pc.online || !!pausedLabel(pc) || !scored(pc);
  const name = client.kind === "demo" ? null : firstName(data.account?.name);
  return (
    <div className={`f-title${pc.online ? "" : " off"}`}>
      <h1>{name ? `${greeting()}, ${name}` : greeting()}</h1>
      {says && <p className="f-verdict">{lead}. {look ? <button type="button" className="linkish" aria-haspopup="dialog" onClick={() => openDetail(FINDING, "all")}>{rest}</button> : rest}.</p>}
    </div>
  );
}
