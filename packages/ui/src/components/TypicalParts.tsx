import { useMemo } from "react";
import { typicalParts, typicalPartsLine } from "@rig/core";
import { useStillPC } from "../state";

/** Over a 3D view of the whole PC: which parts are drawn as typical ones because Rig can't see them, so the drawing isn't taken for what's inside. */
export function TypicalParts({ className = "stage-typical" }: { className?: string }) {
  const pc = useStillPC();
  const line = useMemo(() => typicalPartsLine(typicalParts(pc)), [pc]);
  return line ? <p className={className}>{line}</p> : null;
}
