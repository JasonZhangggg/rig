// What a person does about their fans: when the dust was cleaned out and what that gained, why they're loud, and which
// cooler the processor has when Rig can't tell.
import { useState } from "react";
import { cleanGain, drawnCooler, formatTemp, typicalParts } from "@rig/core";
import { useHistory } from "../../reads";
import { useApp, useTempUnit } from "../../state";
import { Piece, PlainRows } from "../plainRows";
import { CLEAN_EVERY, daysSince } from "../shared";

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** When the dust was last cleaned out, so Rig can remind you when it's due. */
export function Dust() {
  const { pc, client, toast } = useApp();
  const unit = useTempUnit(), ago = daysSince(pc.cleanedAt), points = useHistory("30d"), at = pc.cleanedAt ? Date.parse(pc.cleanedAt) : null;
  const g = at !== null && points ? cleanGain(points, at, Date.now(), pc) : null, t = (c: number) => formatTemp(c, unit);
  // The date before "I cleaned it today", so Undo can put it back. Null: nothing to undo in this visit.
  const [before, setBefore] = useState<{ at: string | undefined } | null>(null);
  const save = (cleanedAt: string | undefined) => client.rename(pc.id, { cleanedAt }).catch(() => toast("Couldn't save that. Try again."));
  const left = ago === null ? null : CLEAN_EVERY - ago;
  return (
    <Piece title="Dust">
      <PlainRows label="Dust" rows={[
        { id: "dust.last", label: "Last cleaned", text: ago === null ? "Not told yet" : ago === 0 ? "Today" : `${days(ago)} ago`, what: "Tell Rig when you clean, and it reminds you when it's due." },
        left !== null && { id: "dust.due", label: "Next", text: left > 0 ? `In ${days(left)}` : "Due now", look: left <= 0, what: `Rig suggests every ${CLEAN_EVERY} days.` },
        g && { id: "dust.gain", label: `In ${g.game}`, text: g.before - g.after >= 2 ? `${t(g.after)}, was ${t(g.before)}` : `${t(g.after)}, same as before`, what: `The ${g.part === "gpu" ? "graphics card" : "processor"} in the same game, before and after you cleaned.` },
      ]} />
      {ago === 0 && before ? <button type="button" className="btn sm" onClick={() => { setBefore(null); void save(before.at); }}>Undo</button>
        : ago !== 0 && <button type="button" className="btn sm" onClick={() => { setBefore({ at: pc.cleanedAt }); void save(new Date().toISOString()); }}>I cleaned it today</button>}
    </Piece>
  );
}

/** The way to quieter fans: Slow or loud? finds what's making them spin up. */
export function TooLoud() {
  const { set } = useApp();
  return <Piece title="Too loud?"><button type="button" className="btn sm" onClick={() => set({ slowLoud: true })}>Find out why</button></Piece>;
}

/**
 * On a desktop whose processor cooler the person hasn't said: which kind it is, or whether Rig's guess is right. The
 * answer is the same choice as the Cooler row under Customize on My PC, and the 3D view draws it.
 */
export function CoolerAsk() {
  const { pc, client, toast } = useApp();
  if (pc.kind === "laptop" || pc.picks?.cooler) return null;
  const c = drawnCooler(pc), guess = c.source === "estimated" && pc.cooler?.because ? (c.kind === "aio" ? "liquid" : "air") : null;
  if (!guess && !typicalParts(pc).includes("cooler")) return null;
  const pick = (cooler: "air" | "liquid") => client.rename(pc.id, { picks: { ...pc.picks, cooler } }).catch(() => toast("Couldn't save that. Try again."));
  return (
    <Piece title="Processor cooler">
      <p className="ps-sub">{guess ? `Rig's guess: ${guess}` : "Air or liquid?"}</p>
      <div className="fan-cooler" role="group" aria-label="Processor cooler">
        <button type="button" className="btn sm" onClick={() => pick("air")}>Air</button>
        <button type="button" className="btn sm" onClick={() => pick("liquid")}>Liquid</button>
      </div>
    </Piece>
  );
}
