import { useMemo } from "react";
import { coolerLine, typicalParts, typicalPartsLine } from "@rig/core";
import { useStillPC } from "../state";
import { useShownLayout } from "../manuals/boardLayout";

/**
 * Over a 3D view of the whole PC: which parts are drawn as typical ones because Rig can't see them, and what Rig went on
 * when it guessed the cooler, so the drawing isn't taken for what's inside.
 */
export function TypicalParts({ className = "stage-typical" }: { className?: string }) {
  const pc = useStillPC();
  const layout = useShownLayout();
  const line = useMemo(() => [typicalPartsLine(typicalParts(pc, layout)), coolerLine(pc)].filter(Boolean).join(" "), [pc, layout]);
  return line ? <p className={className}>{line}</p> : null;
}
