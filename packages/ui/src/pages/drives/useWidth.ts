import { useLayoutEffect, useRef, useState } from "react";

/** An element's width, kept as it changes. 0 before it's measured. */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null), [px, setPx] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setPx(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { if (el.clientWidth) setPx(el.clientWidth); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, px };
}
