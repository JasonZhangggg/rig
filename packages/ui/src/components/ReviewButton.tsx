import { useState, type ReactNode } from "react";
import type { Step } from "@rig/core";
import { useActions } from "../state";

/** Opens the review sheet for steps from Rig's fix catalog. The sheet reads the values first, so the button says so until it opens. */
export function ReviewButton({ steps, why, className = "btn sm", children }: { steps: Step[]; why: string; className?: string; children: ReactNode }) {
  const { review } = useActions();
  const [reading, setReading] = useState(false);
  return (
    <button type="button" className={className} aria-disabled={reading || undefined}
      onClick={() => { if (reading) return; setReading(true); void review(steps, { by: "you", why }).finally(() => setReading(false)); }}>
      {reading ? "Reading the setting…" : children}
    </button>
  );
}
