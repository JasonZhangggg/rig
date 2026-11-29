import { useRef } from "react";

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
 * away under the answer's top. An answer that only looked over the PC's readings has nothing to fold away.
 */
export function Activity({ steps, live, written }: { steps?: string[]; live: boolean; written: number }) {
  // How much of the answer was written when the newest step came. Words after it mean that step is done.
  const seen = useRef({ count: 0, at: 0 });
  const count = steps?.length ?? 0;
  if (count !== seen.current.count) seen.current = { count, at: written };
  if (!steps?.length) return null;
  const answered = written > 0;
  const busy = live && (!answered || written <= seen.current.at);
  const list = (shown: string[], from: number) => (
    <ol className="activity-list">
      {shown.map((s, i) => {
        const now = busy && from + i === steps.length - 1;
        return <li key={from + i} className={now ? "now" : undefined} aria-current={now ? "step" : undefined}>{now ? <Spin /> : <Tick />}<span>{s}</span></li>;
      })}
    </ol>
  );
  // Nothing written yet: the steps are the answer so far.
  if (live && !answered) {
    const from = Math.max(0, steps.length - SHOWN);
    return <div className="activity working" role="status" aria-label="What Rig is doing">{list(steps.slice(from), from)}</div>;
  }
  if (!busy && steps.length < 2) return null;
  const n = steps.length;
  return (
    <details className="activity record">
      <summary>
        {busy ? <><Spin /><span>{steps[n - 1]}</span></> : <span>Rig took {n} steps</span>}
        <svg className="activity-chev" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </summary>
      {list(steps, 0)}
    </details>
  );
}
