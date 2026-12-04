import type { CSSProperties } from "react";
import { seenLabel } from "@rig/core";
import { Warm } from "../../components/common";
import { useTip } from "../../components/Tip";
import { useApp, useTemp, useTempText } from "../../state";
import { dateText } from "../../dateText";
import { greeting, shortType } from "../shared";
import { scoreTipOf, scored, useHomeIssues } from "./widgets";

/** At most this many live temperatures; space used comes after them. */
const GAUGES = 4;

/**
 * Home's first lines: is the PC all right, and what to do. The score with its tick bar, the verdict in words with the
 * Slow or loud? check under it, and the few live figures that tell it at a glance, each one a way into its part. What is
 * wrong is Things to look at's to say, once, under this.
 */
export function Readout({ name }: { name: string | null }) {
  const { pc, set, go } = useApp();
  const { open } = useHomeIssues();
  const temp = useTemp();
  const inUnit = useTempText();
  const t = useTip();
  const now = new Date();
  const known = scored(pc);
  const low = known && pc.health < 75;
  const status = open.length === 0 ? "Nothing needs a look." : open.length === 1 ? "One thing needs a look." : `${open.length} things need a look.`;
  const verdict = !pc.online ? `${pc.name} is offline. ${seenLabel(pc)}.`
    : `${known ? `${pc.name} is ${low ? "not at its best" : "running well"}.` : `Rig is getting to know ${pc.name}.`} ${status}`;
  // Live figures only while the PC is there to read; space used stays true when it's off.
  const reads = pc.online ? Object.entries(pc.parts ?? {}).filter(([, p]) => p.temp != null).slice(0, GAUGES) : [];
  const st = pc.storage;
  const free = st ? st.slices.filter((s) => s.label === "Free").reduce((n, s) => n + s.gb, 0) : 0;
  const used = st?.totalGb ? Math.round(((st.totalGb - free) / st.totalGb) * 100) : null;
  const part = (id: string) => { set({ selected: id, tab: "live" }); go("pc"); };
  const drives = () => { set({ selected: "ssd", tab: pc.drives?.length ? "drives" : "live" }); go("pc"); };
  return (
    <section className={`f-readout${!pc.online ? " off" : ""}`} aria-label={`How ${pc.name} is doing`}>
      <div
        className={`f-score${known ? "" : " unscored"}${low ? " low" : ""}`} role="img"
        aria-label={known ? `Health score ${pc.health} of 100` : "No health score yet"}
        {...(known ? { tabIndex: 0, ...t.on(scoreTipOf(pc.breakdown, inUnit), "below") } : {})}
      >
        <b aria-hidden="true">{known ? pc.health : "–"}</b><span aria-hidden="true">/100</span>
        <i aria-hidden="true" style={{ "--v": `${known ? pc.health : 0}%` } as CSSProperties} />
      </div>
      <div className="f-says">
        <p className="f-greet">{greeting()}{name ? `, ${name}` : ""} <span>{dateText(now, { weekday: "long" })}, {dateText(now, { month: "long" })} {now.getDate()}</span></p>
        <p className="f-verdict">{verdict}</p>
        <button type="button" className="f-check" onClick={() => set({ slowLoud: true })}>Slow or loud? <span>Check now</span></button>
      </div>
      {(reads.length > 0 || used != null) && (
        <div className="f-gauges" role="group" aria-label="Readings">
          {reads.map(([id, p]) => (
            <button key={id} type="button" className={`f-gauge${p.warn ? " hot" : ""}`} onClick={() => part(id)}>
              <span>{shortType(p.type)}</span> <b>{temp(p.temp, { mark: "degree" })}{p.warn && <Warm />}</b>
            </button>
          ))}
          {used != null && (
            <button type="button" className="f-gauge" onClick={drives}><span>Space used</span> <b>{used}%</b></button>
          )}
        </div>
      )}
      {t.node}
    </section>
  );
}
