// The board from above with one spot in blue and its printed name beside it, at the end of a line.
import { useMemo } from "react";
import { ownLayout, spotName, type BoardVisual } from "@rig/core";
import { BoardPlan, type Look, type PlanLead } from "../../board/BoardPlan";
import { centre, frameOf, nearest, spread } from "../../board/planLayout";

const NONE: readonly PlanLead[] = [];

export function Board({ v }: { v: BoardVisual }) {
  const { side, names, leads, looks } = useMemo(() => {
    const { board } = v, spots = v.spots.flatMap((id) => board.items.find((i) => i.id === id) ?? []);
    // The names stand on one side, the first spot's nearest, so the drawing keeps its size in a narrow chat.
    const side = spots[0] && centre(spots[0])[0] < board.w * 0.5 ? ("left" as const) : ("right" as const);
    const placed = spread(spots.map((i) => ({ id: i.id, at: centre(i), side })), board), of = new Map(spots.map((i) => [i.id, i]));
    return {
      side, looks: new Map<string, Look>(spots.map((i) => [i.id, "pick"])),
      names: placed.map((p) => ({ id: p.id, y: p.y, name: spots.length === 1 ? v.label : spotName(of.get(p.id)!, ownLayout(board)) })),
      leads: spots.length ? placed.map((p): PlanLead => ({ ...p, item: p.id, at: nearest(of.get(p.id)!, p, frameOf(board)) })) : NONE,
    };
  }, [v]);
  return (
    <div className="viz-board" data-side={side}>
      <BoardPlan board={v.board} looks={looks} leads={leads} over={null} sata={0} quiet />
      <div className="viz-board-names">{names.map((n) => <b key={n.id} style={{ top: `${n.y.toFixed(2)}%` }}>{n.name}</b>)}</div>
    </div>
  );
}
