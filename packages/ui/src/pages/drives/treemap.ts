export interface Box { x: number; y: number; w: number; h: number; i: number }

/** Which way each of the first three rows is laid: standing on the left, or lying on top. */
const WAYS = Array.from({ length: 8 }, (_, n) => [1, 2, 4].map((bit) => !(n & bit)));

/** Blocks in proportion to their values, laid the way that leaves most of them room for a label this large, and then the nearest to square. */
export function treemap(values: readonly number[], w: number, h: number, label: { w: number; h: number }): Box[] {
  const score = (of: Box[]) => of.filter((b) => b.w >= label.w && b.h >= label.h).length - Math.max(0, ...of.map((b) => Math.max(b.w / b.h, b.h / b.w))) / 100;
  return WAYS.map((ways) => lay(values, w, h, ways)).reduce((best, x) => (score(x) > score(best) ? x : best));
}

/** In rows, each as near square blocks as it can be. Those `ways` doesn't speak for take the shorter side of what's left. `i` is a value's place in the list, which goes from the largest down. */
function lay(values: readonly number[], w: number, h: number, ways: readonly boolean[]): Box[] {
  const items = values.map((v, i) => ({ v, i })).filter((x) => x.v > 0), total = items.reduce((n, x) => n + x.v, 0), out: Box[] = [];
  if (!total || w <= 0 || h <= 0) return out;
  const scale = (w * h) / total, areaOf = (row: { v: number }[]) => row.reduce((n, a) => n + a.v * scale, 0);
  const worst = (row: { v: number }[], side: number) => { const s = areaOf(row), of = row.map((a) => a.v * scale); return Math.max((side * side * Math.max(...of)) / (s * s), (s * s) / (side * side * Math.min(...of))); };
  let x = 0, y = 0, n = 0, across = ways[0], row: { v: number; i: number }[] = [];
  const put = () => {
    const thick = areaOf(row) / (across ? h - y : w - x);
    let at = across ? y : x;
    for (const a of row) { const long = (a.v * scale) / thick; out.push(across ? { x, y: at, w: thick, h: long, i: a.i } : { x: at, y, w: long, h: thick, i: a.i }); at += long; }
    if (across) x += thick; else y += thick;
    across = ways[++n] ?? w - x >= h - y;
  };
  for (const it of items) {
    const side = across ? h - y : w - x;
    if (!row.length || worst([...row, it], side) <= worst(row, side)) row.push(it); else { put(); row = [it]; }
  }
  put();
  return out;
}
