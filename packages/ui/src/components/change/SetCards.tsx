// A few of Rig's recipe steps the person chose together on a page, each on its own card: read as it opens, applied
// only once approved. Not now puts away just that card; the group closes once none is left. Tune's Stop background
// apps and the sets on Windows settings use it.

import { useEffect, useRef, useState } from "react";
import type { RecipeStep } from "@rig/core";
import { RecipeCard } from "./RecipeCard";

export function SetCards({ steps, label, why, titleOf, tidy, onClose, onChanged }: {
  steps: RecipeStep[];
  /** The group's name, for screen readers. */
  label: string;
  /** Why, in Changes. */
  why: string;
  /** Each change's title in Changes. */
  titleOf: (step: RecipeStep) => string;
  /** In a dialog of its own: each card tidy. */
  tidy?: boolean;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { if (away.size === steps.length) onClose(); }, [away, steps.length, onClose]);
  return (
    <div ref={box} tabIndex={-1} className="tn-set" role="group" aria-label={label}>
      {steps.map((s, i) => !away.has(s.id) && (
        <RecipeCard key={s.id} step={s} title={titleOf(s)} why={why} place={steps.length > 1 ? `${i + 1} of ${steps.length}` : undefined} tidy={tidy}
          onClose={() => setAway((a) => new Set(a).add(s.id))} onChanged={onChanged} />
      ))}
    </div>
  );
}
