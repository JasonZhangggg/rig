import { seenLabel } from "@rig/core";
import { Warm } from "../../components/common";
import { useTip } from "../../components/Tip";
import { useApp, useTemp, useTempText } from "../../state";
import { dateText } from "../../dateText";
import { greeting, shortType } from "../shared";
import { healthWhy, scoreTipOf, scored, useHomeIssues } from "./widgets";

/** At most this many live temperatures; space used comes after them. */
const GAUGES = 4;

/**
 * Home's first lines: is the PC all right, and what to do. The PC's name, huge and thin, then the verdict in one short
 * line in two tones: how the PC is doing, bright, then how many things need a look, in grey. What they are is on the
 * 3D PC's note and in Things to look at, so it isn't said here again. Under it the health score in a ring that fills with it, with what
 * holds it down in words, and apart from it the Slow or loud? check, a button of its own. The ring takes its color from
 * the verdict, so the two never disagree: green when nothing needs a look, plain ink when the score is fine but
 * something is worth a look, orange only when the score itself is low. Over the 3D stage (`chips`) the score and the check
 * are two small chips, and what holds the score down is in the score's card. Last the live figures, when nothing below
 * shows them.
 */
export function Readout({ name, figures = true, chips = false }: { name: string | null; figures?: boolean; chips?: boolean }) {
  const { pc, set, go } = useApp();
  const { open } = useHomeIssues();
  const temp = useTemp();
  const inUnit = useTempText();
  const t = useTip();
  const now = new Date();
  const known = scored(pc);
  const low = known && pc.health < 75;
  const lead = !pc.online ? "Offline." : known ? (low ? "Not at its best." : "Running well.") : "Getting to know it.";
  const rest = !pc.online ? `${seenLabel(pc)}.`
    : open.length === 0 ? "Nothing needs a look."
    : open.length === 1 ? "One thing needs a look."
    : `${open.length} things need a look.`;
  // Live figures only while the PC is there to read; space used stays true when it's off.
  const reads = figures && pc.online ? Object.entries(pc.parts ?? {}).filter(([, p]) => p.temp != null).slice(0, GAUGES) : [];
  const st = pc.storage;
  const free = st ? st.slices.filter((s) => s.label === "Free").reduce((n, s) => n + s.gb, 0) : 0;
  const used = figures && st?.totalGb ? Math.round(((st.totalGb - free) / st.totalGb) * 100) : null;
  const part = (id: string) => { set({ selected: id, tab: "live" }); go("pc"); };
  const drives = () => { set({ selected: "ssd", tab: pc.drives?.length ? "drives" : "live" }); go("pc"); };
  return (
    <section className={`f-readout${!pc.online ? " off" : ""}${chips ? " chips" : ""}`} aria-label={`How ${pc.name} is doing`}>
      <div className="f-says">
        <p className="f-greet">{greeting()}{name ? `, ${name}` : ""} <span>{dateText(now, { weekday: "long" })}, {dateText(now, { month: "long" })} {now.getDate()}</span></p>
        <p className="f-name">{pc.name}</p>
        <p className="f-verdict"><b>{lead}</b> <span>{rest}</span></p>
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
          <p className="f-score-says">
            <b>{known ? `Health ${pc.health} of 100` : "Health"}</b>
            <span>{known ? inUnit(healthWhy(pc.breakdown, "Every check passed.")) : `Rig scores ${pc.name} once it has had a good look.`}</span>
          </p>
        </div>
        <button type="button" className="f-check" onClick={() => set({ slowLoud: true })}><span>Slow or loud?</span> <b>Check now</b></button>
      </div>
      {(reads.length > 0 || used != null) && (
      <div className="f-figs" role="group" aria-label="Readings">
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
