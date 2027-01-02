// The frame every visual in an answer stands in: what it is, when it's from, the drawing, and the way to the same thing
// in Rig. The drawing says one thing; the frame adds nothing but that.
import { memo, type ComponentType } from "react";
import { parseAppLink, parseManualLink, visualText, type Drawing, type Visual } from "@rig/core";
import { useActions, useTempText, useTempUnit, type Actions } from "../../../state";
import { openManualLink } from "../../../manuals/viewerState";
import { Bars } from "./Bars";
import { Board } from "./Board";
import { Columns } from "./Columns";
import { Events } from "./Events";
import { Lines } from "./Lines";
import { Page } from "./Page";
import { Pairs } from "./Pairs";
import { Pins } from "./Pins";
import { Ports } from "./Ports";
import { Space } from "./Space";
import { Table } from "./Table";
import { when } from "./words";

/** How each drawing is drawn. A new one is a row here. */
const VIEWS: { [K in Drawing]: ComponentType<{ v: Extract<Visual, { kind: K }> }> } = {
  lines: Lines, pairs: Pairs, bars: Bars, columns: Columns, events: Events, space: Space, board: Board, pins: Pins, ports: Ports, page: Page, table: Table,
};

/** The drawings that hold no words of their own. The rest are lists and tables a screen reader reads as they are. */
const DRAWN: ReadonlySet<Drawing> = new Set<Drawing>(["lines", "columns", "board", "pins"]);

export const VisualCard = memo(function VisualCard({ visual: v }: { visual: Visual }) {
  const inUnit = useTempText(), unit = useTempUnit();
  const View = VIEWS[v.kind] as ComponentType<{ v: Visual }>;
  const under = [v.sub, v.span && when(v.span)].filter(Boolean).join(", ");
  return (
    <figure className="viz" data-drawing={v.kind}>
      <figcaption className="viz-head">
        <div>
          <b>{v.title}</b>
          {under && <span>{under}</span>}
        </div>
        <Open url={v.open} />
      </figcaption>
      <View v={v} />
      {v.note && <p className="viz-note">{inUnit(v.note)}</p>}
      {DRAWN.has(v.kind) && <p className="sr-only">{visualText(v, { now: Date.now(), unit })}</p>}
    </figure>
  );
});

/** The same thing in Rig, where the person can go on looking. */
function Open({ url }: { url?: string }) {
  const app = useActions() as Actions | null;
  const place = parseAppLink(url), manual = parseManualLink(url);
  if (!app || (!place && !manual)) return null;
  return <button type="button" className="f-link viz-open" onClick={() => (place ? app.openLink(place) : openManualLink(url!))}>{manual ? "Open the manual" : "See more"}</button>;
}
