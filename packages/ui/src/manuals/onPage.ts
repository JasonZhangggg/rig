// Where a name is printed on a manual's page, from the pieces of text pdf.js reads off it.
import { nameOnPage } from "@rig/core";

/** A piece of text as pdf.js gives it: where it starts and which way it runs (transform), and its size. */
export interface Piece { str: string; width: number; height: number; transform: number[]; hasEOL?: boolean }
/** A place on a page, each side a share of the page's. */
export interface Ring { x: number; y: number; w: number; h: number }
type Point = [number, number];

/** About how wide each letter is next to the others, since a PDF gives only the whole piece's width. */
const letter = (c: string) => (/[MW@%]/.test(c) ? 0.87 : /[A-Z0-9+]/.test(c) ? 0.67 : /[iljtfrI.,:;'|!()[\] -]/.test(c) ? 0.32 : 0.55);
const wide = (s: string) => [...s].reduce((w, c) => w + letter(c), 0);

/** The corners of a run of a piece's letters. Labels on a drawing often stand on end, so they follow the way it runs. */
function corners({ str, width, height, transform: [a, b, c, d, e, f] }: Piece, from: number, to: number): Point[] {
  const along = Math.hypot(a, b) || 1, up = Math.hypot(c, d) || 1, tall = height || up;
  const all = wide(str) || 1, upTo = (k: number) => wide(str.slice(0, k)) / all;
  const at = (k: number, rise: number): Point => [e + (a / along) * width * upTo(k) + (c / up) * tall * rise, f + (b / along) * width * upTo(k) + (d / up) * tall * rise];
  return [at(from, -0.2), at(to, -0.2), at(from, 0.9), at(to, 0.9)];
}

/**
 * The name's place, or null when it isn't on the page. A label that is only the name comes before the name in a sentence:
 * it's the one on the drawing. `place` turns the PDF's own points into shares of the page as it's seen.
 */
export function ringFor(pieces: readonly Piece[], find: string, place: (x: number, y: number) => Point): Ring | null {
  const name = nameOnPage(find), label = pieces.find((p) => name.exec(p.str)?.[0] === p.str.trim());
  let text = "";
  // Which letter of which piece each letter of the line is, joined the way the page's saved text was (joinTextItems).
  const from: ([Piece, number] | null)[] = [];
  const add = (s: string, p: Piece | null) => { for (let k = 0; k < s.length; k++) from.push(p && [p, k]); text += s; };
  let prev: Piece | undefined;
  for (const p of label ? [label] : pieces) {
    if (prev && !prev.hasEOL) add(Math.abs(p.transform[5] - prev.transform[5]) > Math.max(2, (p.height || prev.height || 10) * 0.4) ? "\n" : /\s$/.test(text) || /^\s/.test(p.str) ? "" : " ", null);
    add(p.str, p);
    if (p.hasEOL) add("\n", null);
    if (p.str || p.hasEOL) prev = p;
  }
  const hit = name.exec(text);
  if (!hit) return null;
  const spans = new Map<Piece, [number, number]>();
  for (const c of from.slice(hit.index, hit.index + hit[0].length)) if (c) spans.set(c[0], [spans.get(c[0])?.[0] ?? c[1], c[1] + 1]);
  const at = [...spans].flatMap(([p, [a, b]]) => corners(p, a, b)).map(([x, y]) => place(x, y)), xs = at.map((p) => p[0]), ys = at.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
