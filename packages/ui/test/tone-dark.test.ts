// A Home tile set to the dark tone, read the way a browser on a light page would: which background and words it ends
// up with. jsdom doesn't work out var(), so the stylesheets are walked here and the custom properties resolved down
// the element's ancestors, as a browser does.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const styles = join(dirname(fileURLToPath(import.meta.url)), "../src/styles");

function load(path: string): string {
  const text = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  return text.replace(/@import\s+"(\.[^"]+)";/g, (_, rel: string) => load(join(dirname(path), rel))).replace(/@import[^;]*;/g, "");
}

interface Decl { prop: string; value: string; spec: number; order: number }
interface Rule { selector: string; decls: [string, string][] }

/** Every rule outside an at-rule, in source order. A page on a desktop with no theme set uses none of them here. */
function rules(src: string): Rule[] {
  const out: Rule[] = [];
  let i = 0;
  while (i < src.length) {
    const open = src.indexOf("{", i);
    if (open < 0) break;
    const head = src.slice(i, open).trim();
    let depth = 1, j = open + 1;
    while (j < src.length && depth) { if (src[j] === "{") depth++; else if (src[j] === "}") depth--; j++; }
    const body = src.slice(open + 1, j - 1);
    if (!head.startsWith("@")) {
      const decls = body.split(";").map((d) => d.trim()).filter((d) => d.includes(":")).map((d) => {
        const k = d.indexOf(":");
        return [d.slice(0, k).trim(), d.slice(k + 1).replace(/!important/, "").trim()] as [string, string];
      });
      out.push({ selector: head, decls });
    }
    i = j;
  }
  return out;
}

/** Split a selector list at its top-level commas. */
function parts(list: string): string[] {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let k = 0; k < list.length; k++) {
    if (list[k] === "(") depth++;
    else if (list[k] === ")") depth--;
    else if (list[k] === "," && !depth) { out.push(list.slice(from, k).trim()); from = k + 1; }
  }
  return [...out, list.slice(from).trim()];
}

function specificity(sel: string): number {
  const s = sel.replace(/:where\([^)]*\)/g, "").replace(/:(not|is|has)\(/g, " ").replace(/\)/g, " ");
  const ids = (s.match(/#[\w-]+/g) ?? []).length;
  const classes = (s.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length;
  const types = (s.replace(/\[[^\]]+\]/g, "").match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? []).length;
  return ids * 10000 + classes * 100 + types;
}

const all = rules(load(join(styles, "index.css")));

/** The winning declarations on one element. */
function cascade(el: Element): Map<string, string> {
  const won = new Map<string, Decl>();
  all.forEach((rule, order) => {
    for (const sel of parts(rule.selector)) {
      if (sel.includes("::")) continue;
      let hit = false;
      try { hit = el.matches(sel); } catch { continue; }
      if (!hit) continue;
      const spec = specificity(sel);
      for (const [prop, value] of rule.decls) {
        const was = won.get(prop);
        if (!was || spec > was.spec || (spec === was.spec && order >= was.order)) won.set(prop, { prop, value, spec, order });
      }
    }
  });
  return new Map([...won].map(([k, d]) => [k, d.value]));
}

/** An element's custom properties as a browser works them out: set on it and resolved there, or inherited. */
function customs(el: Element | null): Map<string, string> {
  if (!el) return new Map();
  const inherited = customs(el.parentElement);
  const own = cascade(el);
  const out = new Map(inherited);
  const resolve = (value: string, seen: Set<string>): string =>
    value.replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (_, name: string, fallback?: string) => {
      if (seen.has(name)) return "";
      if (own.has(name)) return resolve(own.get(name)!, new Set([...seen, name]));
      return inherited.get(name) ?? fallback ?? "";
    });
  for (const [k, v] of own) if (k.startsWith("--")) out.set(k, resolve(v, new Set([k])));
  return out;
}

/** What a property ends up as on an element, with its var()s worked out against that element. */
function computed(el: Element, prop: string): string {
  const own = cascade(el).get(prop);
  if (own == null) return prop === "color" && el.parentElement ? computed(el.parentElement, prop) : "";
  const vars = customs(el);
  let value = own;
  for (let n = 0; n < 10 && value.includes("var("); n++) value = value.replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (_, name: string, fb?: string) => vars.get(name) ?? fb ?? "");
  return value.trim();
}

function tile(kind: string) {
  document.documentElement.removeAttribute("data-theme");
  document.body.innerHTML = `<div class="dash"><div class="dg"><div class="dw tone-dark" data-kind="${kind}" data-frame="tile"><span class="words">Health</span></div></div></div>`;
  return document.querySelector(".dw")!;
}

const GRAPHITE = "#0D0D0D";

describe("a Home tile set to the dark tone on a light page", () => {
  it.each(["health", "storage", "todo", "temps"])("draws the %s tile in graphite with light words", (kind) => {
    const el = tile(kind);
    const bg = computed(el, "background") || computed(el, "background-color");
    expect(bg.toUpperCase()).toBe(GRAPHITE);
    expect(computed(el.querySelector(".words")!, "color").toUpperCase()).toBe("#F5F5F7");
  });

  it("tints a status chip from the dark tile, not the white page", () => {
    const el = tile("todo");
    expect(customs(el).get("--good-bg")).toContain(GRAPHITE);
    expect(customs(el).get("--card-well")).not.toBe(customs(document.body).get("--card-well"));
  });
});
