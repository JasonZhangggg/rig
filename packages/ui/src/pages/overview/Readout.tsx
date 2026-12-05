import { useState } from "react";
import { seenLabel } from "@rig/core";
import { Warm } from "../../components/common";
import { useTip } from "../../components/Tip";
import { useApp, useTemp, useTempText } from "../../state";
import { greeting, shortType } from "../shared";
import { healthWhy, scoreTipOf, scored, useHomeIssues } from "./widgets";

const Go = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 8h8.5M8.5 4.5 12 8l-3.5 3.5" /></svg>;
const More = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4.5 6.5 3.5 3.5 3.5-3.5" /></svg>;

/** At most this many live temperatures; space used comes after them. */
const GAUGES = 4;

/**
 * Home's first lines: is the PC all right, and what to do. The PC's name, huge and heavy, then the verdict as the page's
 * lede in two tones: how the PC is doing, bright, then how many things need a look, in grey. What they are is on the
 * 3D PC's card and in Things to look at, so it isn't said here again. Under it the health score in a ring that fills
 * with it, with what holds it down on request, and beside it the Slow or loud? check, a plain button of its own. A
 * greeting only when Rig knows whose PC it is. The ring takes its color from
 * the verdict, so the two never disagree: green when nothing needs a look, plain ink when the score is fine but
 * something is worth a look, orange only when the score itself is low. Last the live figures: each temperature now
 * when the 3D PC stands beside the readout ("temps"), or every figure with space used when nothing below shows them ("all").
 */
export function Readout({ name, figures = "all" }: { name: string | null; figures?: "all" | "temps" | false }) {
  const { pc, set, go } = useApp();
  const { open } = useHomeIssues();
  const temp = useTemp();
  const inUnit = useTempText();
  const t = useTip();
  const [more, setMore] = useState(false);
  const known = scored(pc);
  const low = known && pc.health < 75;
  const lead = !pc.online ? "Offline." : known ? (low ? "Not at its best." : "Running well.") : "Getting to know it.";
  const rest = !pc.online ? `${seenLabel(pc)}.`
    : open.length === 0 ? "Nothing needs a look."
    : open.length === 1 ? "One thing needs a look."
    : `${open.length} things need a look.`;
  // Live figures only while the PC is there to read; space used stays true when it's off.
  const reads = figures !== false && pc.online ? Object.entries(pc.parts ?? {}).filter(([, p]) => p.temp != null).slice(0, GAUGES) : [];
  const st = pc.storage;
  const free = st ? st.slices.filter((s) => s.label === "Free").reduce((n, s) => n + s.gb, 0) : 0;
  const used = figures === "all" && st?.totalGb ? Math.round(((st.totalGb - free) / st.totalGb) * 100) : null;
  const part = (id: string) => { set({ selected: id, tab: "live" }); go("pc"); };
  const drives = () => { set({ selected: "ssd", tab: pc.drives?.length ? "drives" : "live" }); go("pc"); };
  return (
    <section className={`f-readout${!pc.online ? " off" : ""}`} aria-label={`How ${pc.name} is doing`}>
      <div className="f-says">
        {name && <p className="f-greet">{greeting()}, {name}</p>}
        <p className="f-name">{pc.name}</p>
        <p className="f-verdict"><b>{lead}</b> <span className={pc.online && open.length ? "is-look" : undefined}>{rest}</span></p>
      </div>
      <div className="f-vitals">
        <div className="f-health-line">
          <div
            className={`f-score${known ? "" : " unscored"}`} data-level={!known ? undefined : low ? "look" : open.length ? "fine" : "good"} role="img"
            aria-label={known ? `Health score ${pc.health} of 100` : "No health score yet"}
            {...(known ? { tabIndex: 0, ...t.on(scoreTipOf(pc.breakdown, inUnit), "below") } : {})}
          >
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle className="tr" cx="50" cy="50" r="44" />
              {known && <circle className="vl" cx="50" cy="50" r="44" pathLength="100" strokeDasharray={`${pc.health} 100`} transform="rotate(-90 50 50)" />}
            </svg>
            <b aria-hidden="true">{known ? pc.health : "–"}</b>
          </div>
          {known ? (
            <button type="button" className="f-score-says" aria-expanded={more} aria-controls="f-score-why" onClick={() => setMore((v) => !v)}>
              <b>Health</b><More />
            </button>
          ) : (
            <p className="f-score-says"><b>Health</b><span>Rig scores {pc.name} once it has had a good look.</span></p>
          )}
        </div>
        <button type="button" className="f-check" onClick={() => set({ slowLoud: true })}><span>Slow or loud?</span> <b>Check now<Go /></b></button>
      </div>
      {known && more && <p id="f-score-why" className="f-score-why">{inUnit(healthWhy(pc.breakdown, "Every check passed."))}</p>}
      {(reads.length > 0 || used != null) && (
      <div className="f-figs" role="group" aria-label={figures === "temps" ? "Temperatures now" : "Readings"}>
        {reads.map(([id, p]) => (
          <button key={id} type="button" className={`f-fig f-gauge${p.warn ? " hot" : ""}`} onClick={() => part(id)}>
            <span>{shortType(p.type)}</span> <b>{temp(p.temp, { mark: "degree" })}{p.warn && <Warm />}</b>
          </button>
        ))}
        {used != null && (
          <button type="button" className="f-fig f-gauge" onClick={drives}><span>Space used</span> <b>{used}%</b></button>
        )}
      </div>
      )}
      {t.node}
    </section>
  );
}
