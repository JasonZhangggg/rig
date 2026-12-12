import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { reducedMotion } from "../appearance";

/** As long as the closing grow in components.css (.reveal), with a frame to spare. */
const CLOSE_MS = 200;

/**
 * Something opened and closed in place, like a part's details or a row of filters: it grows to its height as it fades
 * in, and shrinks back as it fades out, rather than jumping. It stays in the page only while it's open or closing, and
 * is inert as it closes, so the keyboard and screen readers skip what's on its way out. `id` and `className` go on
 * the box that holds the children.
 */
export function Reveal({ open, id, className, children }: { open: boolean; id?: string; className?: string; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (box.current) box.current.inert = !open; }, [open, shown]);
  useEffect(() => {
    if (open || !shown) return;
    const t = setTimeout(() => setShown(false), reducedMotion() ? 0 : CLOSE_MS);
    return () => clearTimeout(t);
  }, [open, shown]);
  if (!shown) return null;
  return (
    <div ref={box} className="reveal" data-open={open || undefined}>
      <div className="reveal-in"><div id={id} className={className}>{children}</div></div>
    </div>
  );
}
