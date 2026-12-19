import { useMemo } from "react";
import { memorySticks, type BoardShape, type StickNow } from "@rig/core";
import { useApp } from "../../state";
import { useBoardChecks } from "../board/BoardView";

/**
 * Each stick in its slot, with the speed it runs at against its kit's and its rated latency, and under them what's
 * worth knowing about how they're fitted (the same checks the board's Slots tab gives). The latency is explained once.
 */
export function MemorySticks({ board }: { board: BoardShape }) {
  const { pc } = useApp();
  const facts = pc.board;
  const sticks = useMemo(() => (facts ? memorySticks(board, facts).sticks : []), [board, facts]);
  const checks = useBoardChecks(board).filter((c) => c.group === "memory");
  if (!sticks.length) return null;
  const cl = sticks.find((s) => s.cl)?.cl;
  // One kit's part number is said once, in the table above; sticks from different batches or kits each say their own.
  const ownParts = new Set(sticks.map((s) => s.partNumber)).size > 1;
  return (
    <>
      <ul className="bu-items mem-sticks" aria-label="Memory sticks">
        {sticks.map((s, i) => <li key={s.slotId ?? `${s.slot}-${i}`} className={s.slow ? "is-slow" : undefined}><b>{s.slot ?? `Stick ${i + 1}`}</b><span>{stickWords(s, ownParts)}</span></li>)}
      </ul>
      {checks.length > 0 && <ul className="bu-checks">{checks.map((c) => <li key={c.key}><b>{c.title}.</b> {c.says}</li>)}</ul>}
      {cl && <p className="bu-note">CL{cl} is how many clock ticks the memory waits before it answers. Rig reads it from the kit's part number.</p>}
    </>
  );
}

function stickWords(s: StickNow, withPart: boolean) {
  const what = [`${s.gb} GB`, s.maker].filter(Boolean).join(" ");
  const speed = !s.mts ? null
    : s.slow ? <><b className="num">{s.mts}</b> of {s.ratedMts} MT/s</>
    // Full speed only within a few percent of its rating: a 6000 kit at 5600 is a little under, said plainly without the warning.
    : s.ratedMts && s.mts < s.ratedMts * 0.97 ? `${s.mts} of ${s.ratedMts} MT/s`
    : s.ratedMts ? `${s.mts} MT/s, its full speed` : `${s.mts} MT/s`;
  return <>{what}{speed && <>, {speed}</>}{s.cl ? `, CL${s.cl}` : ""}{withPart && s.partNumber ? `, part ${s.partNumber}` : ""}</>;
}
