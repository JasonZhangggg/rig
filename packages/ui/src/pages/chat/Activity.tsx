import type { ActivityStep } from "@rig/core";

/** A tick beside a step Rig has done. */
const Tick = () => (
  <svg className="activity-mark" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const Spin = () => <span className="activity-mark activity-spin" aria-hidden="true" />;

/** Steps kept in view while Rig works before it has written anything: the newest few. */
const SHOWN = 5;

/**
 * What Rig is doing while it answers, one plain line per step, and afterwards a short record of what it did, folded
 * away at the answer's top. `written` is how much of the answer there is so far.
 */
export function Activity({ steps, live, written }: { steps?: ActivityStep[]; live: boolean; written: number }) {
  if (!steps?.length) return null;
  const newest = steps[steps.length - 1];
  // The newest step is going on until words come after it.
  const busy = live && newest.at >= written;
  // Keyed by each step's place in the whole answer, so only a step that just came mounts (and fades in), even once
  // the oldest have scrolled out of the newest few.
  const list = (shown: ActivityStep[], label?: string) => (
    <ol className="activity-list" aria-label={label}>
      {shown.map((s) => {
        const now = busy && s === newest;
        return <li key={steps.indexOf(s)} className={now ? "now" : undefined} aria-current={now ? "step" : undefined}>{now ? <Spin /> : <Tick />}<span>{s.text}</span></li>;
      })}
    </ol>
  );
  // Nothing written yet: the steps are the answer so far.
  if (live && !written) return <div className="activity working">{list(steps.slice(-SHOWN), "What Rig is doing")}</div>;
  // Afterwards, only what Rig actually went and did. Looking over the readings it already had isn't worth keeping.
  const kept = steps.filter((s) => !s.brief);
  if (!busy && !kept.length) return null;
  return (
    <details className="activity record">
      <summary>
        {busy ? <><Spin /><span>{newest.text}</span></> : <span>What Rig did ({kept.length})</span>}
        <svg className="activity-chev" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </summary>
      {list(busy ? steps : kept)}
    </details>
  );
}
