import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ActivityStep } from "@rig/core";
import { reducedMotion } from "../../appearance";

/** A tick beside a step Rig has done. */
const Tick = () => (
  <svg className="activity-mark" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const Spin = () => <span className="activity-mark activity-spin" aria-hidden="true" />;

/** When each answer still being written started, so its clock carries on from "Thinking" through the steps. */
const started = new Map<string, number>();
/** Seconds are shown only once a wait is long enough to wonder about. */
const SHOW_AFTER_S = 3;

/** Seconds since Rig started on answer `id`, ticking while `live`; null until it's worth showing. */
function useElapsed(id: string, live: boolean): number | null {
  if (live && !started.has(id)) started.set(id, Date.now());
  const [, tick] = useState(0);
  useEffect(() => {
    if (!live) { started.delete(id); return; }
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [id, live]);
  const at = started.get(id);
  if (!live || at === undefined) return null;
  const s = Math.floor((Date.now() - at) / 1000);
  return s >= SHOW_AFTER_S ? s : null;
}

const Seconds = ({ s }: { s: number | null }) => s === null ? null : <span className="activity-time">{s}s</span>;

/** Before Rig has a step to name or a word to show: "Thinking", with a light passing over it. */
export function Thinking({ id }: { id: string }) {
  const s = useElapsed(id, true);
  return <p className="thinking"><span className="shimmer">Thinking</span><Seconds s={s} /></p>;
}

/** How long Rig worked, in words: "12s", "1m 5s". */
function workedFor(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 1) return "under a second";
  if (s < 60) return `${s}s`;
  return s % 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s / 60}m`;
}
const stepCount = (n: number) => `${n} ${n === 1 ? "step" : "steps"}`;

/** Steps kept in view while Rig works before it has written anything: the newest few. */
const SHOWN = 5;
/** How long those steps take to fold away once the answer starts (activity-fold in chat.css). */
const FOLD_MS = 220;

/**
 * What Rig is doing while it answers, one plain line per step, and afterwards a short record of what it did, folded
 * away at the answer's top. `written` is how much of the answer there is so far; `worked` how long Rig took, once
 * it's done, where it was kept.
 */
export function Activity({ id, steps, live, written, worked }: { id: string; steps?: ActivityStep[]; live: boolean; written: number; worked?: number }) {
  const working = live && !written && !!steps?.length;
  // The clock runs until the first words: after that the answer itself shows Rig is on it.
  const seconds = useElapsed(id, live && !written);
  // When the first words come, the steps fold up under "What Rig did" instead of vanishing in one frame.
  const [folding, setFolding] = useState<ActivityStep[] | null>(null);
  const was = useRef(working);
  useLayoutEffect(() => {
    const ended = was.current && !working;
    was.current = working;
    if (!ended || !steps?.length || reducedMotion()) return;
    setFolding(steps.slice(-SHOWN));
    const t = setTimeout(() => setFolding(null), FOLD_MS);
    return () => clearTimeout(t);
  }, [working]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!steps?.length) return null;
  const newest = steps[steps.length - 1];
  // The newest step is going on until words come after it.
  const busy = live && newest.at >= written;
  // Keyed by each step's place in the whole answer, so only a step that just came mounts (and fades in), even once
  // the oldest have scrolled out of the newest few.
  // While steps still come, the line to each new one draws down to it (chat.css).
  const list = (shown: ActivityStep[], label?: string) => (
    <ol className={`activity-list${busy ? " live" : ""}`} aria-label={label}>
      {shown.map((s) => {
        const now = busy && s === newest;
        return (
          <li key={steps.indexOf(s)} className={now ? "now" : undefined} aria-current={now ? "step" : undefined}>
            {now ? <Spin /> : <Tick />}<span className={now ? "shimmer" : undefined}>{s.text}</span>{now && <Seconds s={seconds} />}
          </li>
        );
      })}
    </ol>
  );
  // Nothing written yet: the steps are the answer so far.
  if (working) return <div className="activity working">{list(steps.slice(-SHOWN), "What Rig is doing")}</div>;
  // Afterwards, only what Rig actually went and did. Looking over the readings it already had isn't worth keeping.
  const kept = steps.filter((s) => !s.brief);
  const fold = folding && <div className="activity-fold" aria-hidden="true"><div>{list(folding)}</div></div>;
  if (!busy && !kept.length) return fold || null;
  return (
    <>
    <details className="activity record">
      <summary>
        {busy ? <><Spin /><span className="shimmer">{newest.text}</span></> : <span>{worked == null ? `What Rig did: ${stepCount(kept.length)}` : `Worked for ${workedFor(worked)}, ${stepCount(kept.length)}`}</span>}
        <svg className="activity-chev" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </summary>
      {list(busy ? steps : kept)}
    </details>
    {fold}
    </>
  );
}
