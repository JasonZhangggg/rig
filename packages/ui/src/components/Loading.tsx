import { useRef, type CSSProperties, type ReactNode } from "react";

/** The lists that hold places for their rows while they load: the Logs feed, Games and the manuals. */
export type PlaceholderShape = "event" | "game" | "manual";

/**
 * Words for a wait, like "Loading your games…": grey, with a light passing over them (the shimmer in components.css),
 * and only after a moment, so a quick read never flashes them.
 *
 * With `rows`, a list's wait: grey rows in the real rows' places instead, so nothing jumps when they come. The words
 * stay for a screen reader. Every wait in the app looks like one of these two.
 */
export function Loading({ children, rows, shape = "event", className }: { children: string; rows?: number; shape?: PlaceholderShape; /** The size and room the line has where it stands. */ className?: string }) {
  if (!rows) return <p className={className ? `loading ${className}` : "loading"} role="status"><span className="shimmer">{children}</span></p>;
  const { list, Row } = shapes[shape];
  return (
    <div className={`loading ph-list ph-${shape}`} role="status">
      <span className="sr-only">{children}</span>
      <div aria-hidden="true">{list(Array.from({ length: rows }, (_, n) => <Row key={n} n={n} />))}</div>
    </div>
  );
}

/** How long a wait stays out of sight (the 150ms delay on `.loading` in components.css). */
const UNSEEN_MS = 150;

/** A class for the real list that takes a list's wait's place, so it fades in rather than swapping in one frame.
 * Nothing for a list that was ready from the start, or came before its wait showed. */
export function useArrive(loading: boolean) {
  const since = useRef<number | null>(null);
  const cls = useRef("");
  if (loading) { since.current ??= Date.now(); cls.current = ""; }
  else if (since.current != null) { cls.current = Date.now() - since.current >= UNSEEN_MS ? "arrive" : ""; since.current = null; }
  return cls.current;
}

/** A grey bar one line of the text around it tall, so a row of them is as tall as the row it stands for. */
function Line({ w, end }: { w: string; end?: boolean }) {
  return <i className={`ph ph-line${end ? " ph-end" : ""}`} style={{ "--w": w } as CSSProperties} />;
}

const of = (widths: string[], n: number) => widths[n % widths.length];

// Each shape is drawn in the real list's own classes, so its places keep the rows' padding, columns and phone layout.
const shapes: Record<PlaceholderShape, { list: (rows: ReactNode[]) => ReactNode; Row: (p: { n: number }) => ReactNode }> = {
  event: {
    list: (rows) => <section className="ev-group"><p className="rows-day"><Line w="96px" /></p><ul className="rows timeline">{rows}</ul></section>,
    Row: ({ n }) => (
      <li className="row has-time">
        <div className="row-main">
          <span className="row-time"><Line w="44px" /></span>
          <span className="row-body">
            <span className="row-title"><Line w={of(["46%", "62%", "38%", "54%"], n)} /></span>
            <span className="row-meta"><Line w={of(["70%", "52%", "64%", "44%"], n)} /></span>
          </span>
        </div>
      </li>
    ),
  },
  game: {
    list: (rows) => <section className="card"><div className="card-head"><Line w="180px" /></div><ul className="gm-list">{rows}</ul></section>,
    Row: ({ n }) => (
      <li>
        <div className="gm-row">
          <i className="ph ph-badge" />
          <span className="gm-name">
            <span className="gm-title"><Line w={of(["58%", "44%", "66%", "50%"], n)} /></span>
            <Line w={of(["72%", "60%", "80%"], n)} />
          </span>
          <span className="gm-hours"><i className="ph ph-bar" style={{ width: of(["100%", "70%", "45%", "30%"], n) }} /><Line w="32px" end /></span>
          <span className="gm-temp"><Line w="76px" /><span className="faint"><Line w="110px" /></span></span>
          <span className="gm-go" />
        </div>
      </li>
    ),
  },
  manual: {
    list: (rows) => <ul className="mt-list">{rows}</ul>,
    Row: ({ n }) => (
      <li className="mn-row">
        <div className="mn-card">
          <div className="mn-row-main">
            <span className="mn-row-body">
              <span className="mn-title"><Line w={of(["40%", "52%", "34%"], n)} /></span>
              <span className="mn-meta"><Line w={of(["64%", "56%", "70%"], n)} /></span>
            </span>
            <span className="mn-row-acts"><i className="ph ph-btn" /></span>
          </div>
        </div>
      </li>
    ),
  },
};
