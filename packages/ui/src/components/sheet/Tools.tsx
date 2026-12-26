// The row under a part's head: its tabs, and at the right end what works on the open tab, Find, Copy and Save picture.
// The tab's own body has the values those need, so it draws them into the row's place from there (a portal).
import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const ToolsPlace = createContext<HTMLElement | null | undefined>(undefined);

/** The row, over the page's body. `tabs` is the tab list, left out on a page with one tab. */
export function ToolRow({ tabs, children }: { tabs?: ReactNode; children: ReactNode }) {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  return (
    <>
      <div className="part-row">{tabs}<div ref={setPlace} className="part-tools" /></div>
      <ToolsPlace.Provider value={place}>{children}</ToolsPlace.Provider>
    </>
  );
}

/** The open tab's tools: in the row over the page, or where they're written on a page without one. */
export function Tools({ children }: { children: ReactNode }) {
  const place = useContext(ToolsPlace);
  if (place === undefined) return <div className="ps-bar">{children}</div>;
  return place && createPortal(children, place);
}
