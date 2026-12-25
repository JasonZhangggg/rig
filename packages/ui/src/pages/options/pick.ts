// A look at other layouts for a part's page: ?option=a, b or c in the address draws that one. Only on this branch.
import type { ComponentType } from "react";

export type Option = "a" | "b" | "c";
export const option = (): Option | null => { const o = new URLSearchParams(location.search).get("option"); return o === "a" || o === "b" || o === "c" ? o : null; };
/** The page to draw: the option's, or the one it has now. */
export const picked = <P,>(now: ComponentType<P>, options: Record<Option, ComponentType<P>>): ComponentType<P> => { const o = option(); return o ? options[o] : now; };
