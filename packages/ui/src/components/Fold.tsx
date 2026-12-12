import { useEffect, useState, type ReactNode } from "react";
import { reducedMotion } from "../appearance";

/** How long a fold takes to close (styles/components.css, .fold[data-closing]). */
const CLOSE_MS = 180;

/**
 * More settings that open in place under the row that shows them: they grow open and push what's below down, rather
 * than 300px of rows landing in one frame. Closing, they fold shut the same way, already gone from the keyboard and
 * screen readers, and leave the page once folded. Reduced motion opens and closes at once.
 */
export function Fold({ id, open, children }: { id?: string; open: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open) { setShown(true); return; }
    if (reducedMotion()) { setShown(false); return; }
    const t = window.setTimeout(() => setShown(false), CLOSE_MS);
    return () => window.clearTimeout(t);
  }, [open]);
  if (!open && !shown) return null;
  return (
    <div className="fold" id={id} {...(open ? {} : { "data-closing": "", "aria-hidden": true, inert: "" })}>
      <div>{children}</div>
    </div>
  );
}
