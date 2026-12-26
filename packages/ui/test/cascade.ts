// The stylesheet applied to elements the app really drew, as a browser would at a given window width: jsdom doesn't
// load CSS or apply media queries, so the rules are matched and ranked here (importance, specificity, then order).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss, { type Rule } from "postcss";
import selectorParser from "postcss-selector-parser";

const stylesDir = join(dirname(fileURLToPath(import.meta.url)), "../src/styles/");
/** A stylesheet's file and before it the ones it imports, in the order a browser reads them. */
const read = (f: string): string[] => [...[...readFileSync(join(stylesDir, f), "utf8").matchAll(/^@import "(\.[^"]+)"/gm)].flatMap((m) => read(join(dirname(f), m[1]))), f];
const files = read("index.css");

interface Decl { prop: string; value: string; important: boolean }
interface Entry { rule: Rule; media: string[]; page: string[]; order: number; decls: Decl[] }

let order = 0;
const entries: Entry[] = [];
for (const f of files) {
  postcss.parse(readFileSync(join(stylesDir, f), "utf8")).walkRules((rule) => {
    const media: string[] = [], page: string[] = [];
    for (let p = rule.parent; p && p.type !== "root"; p = p.parent) {
      if (p.type !== "atrule") continue;
      const a = p as postcss.AtRule;
      if (/keyframes$/i.test(a.name) || a.name === "starting-style" || a.name === "supports") return;
      if (a.name === "media") media.push(a.params);
      if (a.name === "container" && a.params.startsWith("page ")) page.push(a.params.slice(5));
    }
    const decls = rule.nodes.filter((n): n is postcss.Declaration => n.type === "decl").map((d) => ({ prop: d.prop, value: d.value, important: !!d.important }));
    entries.push({ rule, media, page, order: order++, decls });
  });
}

export interface Window { width: number; reduce?: boolean; coarse?: boolean; /** How wide the page's own area is, when Ask or a folded sidebar makes it other than usual. */ page?: number }

/** The room a page has in a window this wide: less the phone's side room, or the sidebar and the page's (shell.css). */
const pageWidth = (w: Window) => w.page ?? (w.width <= 760 ? w.width - 32 : w.width - 296);

/** Whether a media condition holds: widths, hover and pointer, and reduced motion; anything else doesn't. */
function holds(params: string, w: Window) {
  return params.split(/\s*,\s*/).some((q) => {
    const parts = [...q.matchAll(/\(([^)]+)\)/g)].map((m) => m[1].replace(/\s+/g, ""));
    if (!parts.length) return false;
    return parts.every((p) => {
      const [k, v] = p.split(":");
      if (k === "max-width") return w.width <= parseFloat(v);
      if (k === "min-width") return w.width >= parseFloat(v);
      if (k === "hover") return v === (w.coarse ? "none" : "hover");
      if (k === "pointer") return v === (w.coarse ? "coarse" : "fine");
      if (k === "prefers-reduced-motion") return v === (w.reduce ? "reduce" : "no-preference");
      return false;
    });
  });
}

function specificity(sel: string): number {
  let a = 0, b = 0, c = 0;
  const count = (nodes: selectorParser.Node[]) => {
    for (const n of nodes) {
      if (n.type === "id") a++;
      else if (n.type === "class" || n.type === "attribute") b++;
      else if (n.type === "tag") c++;
      else if (n.type === "pseudo") {
        if (n.value.startsWith("::")) c++;
        else if (n.value === ":where") continue;
        else if ([":is", ":not", ":has"].includes(n.value)) {
          const best = Math.max(0, ...n.nodes.map((s) => specificity(String(s))));
          a += Math.floor(best / 1e6); b += Math.floor(best / 1e3) % 1e3; c += best % 1e3;
        } else b++;
      }
    }
  };
  selectorParser((root) => root.each((s) => count(s.nodes))).processSync(sel);
  return a * 1e6 + b * 1e3 + c;
}

const sides = (v: string) => {
  const p = v.trim().split(/\s+(?![^(]*\))/);
  return { top: p[0], right: p[1] ?? p[0], bottom: p[2] ?? p[0], left: p[3] ?? p[1] ?? p[0] };
};

/**
 * The value the cascade gives `prop` on `el` (or its `::before` or `::after`), or undefined when no rule sets it. Reads
 * padding and margin shorthands.
 */
export function computed(el: Element, prop: string, w: Window = { width: 1440 }, pseudo?: "::before" | "::after"): string | undefined {
  const short = /^(padding|margin)-(top|right|bottom|left)$/.exec(prop);
  let best: { rank: number[]; value: string } | undefined;
  for (const e of entries) {
    if (!e.decls.some((d) => d.prop === prop || (short && d.prop === short[1]))) continue;
    if (!e.media.every((m) => holds(m, w)) || !e.page.every((p) => holds(p, { ...w, width: pageWidth(w) }))) continue;
    for (const sel of e.rule.selectors) {
      if (pseudo ? !sel.endsWith(pseudo) : sel.includes("::")) continue;
      let hit = false;
      try { hit = el.matches(pseudo ? sel.slice(0, -pseudo.length) : sel); } catch { hit = false; }
      if (!hit) continue;
      const spec = specificity(sel);
      for (const d of e.decls) {
        let value: string | undefined;
        if (d.prop === prop) value = d.value;
        else if (short && d.prop === short[1]) value = sides(d.value)[short[2] as "top"];
        if (value === undefined) continue;
        const rank = [d.important ? 1 : 0, spec, e.order];
        if (!best || rank[0] > best.rank[0] || (rank[0] === best.rank[0] && (rank[1] > best.rank[1] || (rank[1] === best.rank[1] && rank[2] >= best.rank[2])))) best = { rank, value };
      }
    }
  }
  return best?.value;
}
