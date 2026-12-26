// The places of a part: a row of words, and the picked one's facts under it. The words, the drawing over them and the
// callouts beside it are one choice (usePlace). Every place's facts share one cell as tall as the tallest, so picking
// another moves nothing under them. The last word is All: every place one under the other.
import { memo, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { arrowKeys } from "../modal";
import { SheetCtx, type SheetPage } from "./context";

export const ALL = "all";

export interface PlaceState {
  /** The picked place's id, or "all". */
  at: string;
  pick: (id: string) => void;
  /** Whether a place's facts show: it's the picked one, or all of them do. */
  shows: (id: string) => boolean;
}

/** Which place a part's page is on, remembered for the part. `ids` in the order of the row; the first is where it opens. */
export function usePlace(part: string, ids: readonly string[]): PlaceState {
  const key = `rig.place.${part}`;
  const [was, setWas] = useState(() => { try { return localStorage.getItem(key); } catch { return null; } });
  // A place this PC's part doesn't have (a laptop chip's slot) leaves the pick as it was, for the one that does.
  const at = was === ALL || (was !== null && ids.includes(was)) ? was : ids[0];
  const pick = useCallback((id: string) => { setWas(id); try { localStorage.setItem(key, id); } catch { /* storage unavailable: kept while the page is open */ } }, [key]);
  return { at, pick, shows: (id) => at === ALL || at === id };
}

export interface Place {
  id: string;
  title: string;
  /** What needs a look here, in a few words: an amber dot on its word, said to a screen reader. */
  look?: string;
  /** Its facts, usually SheetCards in Cols. In a place a SheetCard has no box round it. */
  body: ReactNode;
}

export function Places({ label, places, place }: { label: string; places: readonly Place[]; place: PlaceState }) {
  const { at, pick, shows } = place;
  const row = useRef<HTMLDivElement>(null);
  const page = useContext(SheetCtx);
  // A value found by its name opens its place.
  const opener = page?.placed;
  useLayoutEffect(() => { if (!opener) return; opener.current = (id) => { if (at !== ALL) pick(id); }; return () => { opener.current = null; }; }, [opener, pick, at]);
  useLayoutEffect(() => {
    const el = row.current, on = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && on && el.scrollWidth > el.clientWidth) el.scrollTo?.({ left: on.offsetLeft - 40 });
  }, [at]);
  const tab = (id: string, title: string, look?: string) => (
    <button key={id} type="button" role="tab" id={`place-${id}`} aria-selected={at === id} aria-controls={id === ALL ? undefined : `placed-${id}`} tabIndex={at === id ? 0 : -1} onClick={() => pick(id)}>
      {title}{look && <i role="img" aria-label={look} />}
    </button>
  );
  return (
    <>
      <div ref={row} className="lv-places" role="tablist" aria-label={label} onKeyDown={arrowKeys("tab")}>
        {places.map((p) => tab(p.id, p.title, p.look))}
        {tab(ALL, "All")}
      </div>
      <div className={`lv-placed${at === ALL ? " is-all" : ""}`}>
        {places.map((p) => <Placed key={p.id} id={p.id} title={p.title} open={shows(p.id)}>{p.body}</Placed>)}
      </div>
    </>
  );
}

/** One place's facts. A closed one keeps its height and is drawn again only when it opens, so live values cost nothing there. */
const Placed = memo(function Placed({ id, title, open, children }: { id: string; title: string; open: boolean; children: ReactNode }) {
  const page = useContext(SheetCtx), kept = useRef<SheetPage | null>(page);
  if (open || kept.current?.sheet !== page?.sheet || kept.current?.coming !== page?.coming) kept.current = page;
  return (
    <section id={`placed-${id}`} data-place={id} role="tabpanel" aria-labelledby={`place-${id}`} aria-hidden={open ? undefined : true} {...(open ? {} : { inert: "" })}>
      <h2 className="lv-place-h">{title}</h2>
      <SheetCtx.Provider value={kept.current}>{children}</SheetCtx.Provider>
    </section>
  );
}, (was, is) => !was.open && !is.open);

/** A place's facts in three columns, two when it's narrower, then one. */
export const Cols = ({ children }: { children: ReactNode }) => <div className="lv-cols">{children}</div>;
