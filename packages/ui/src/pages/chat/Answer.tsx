import { Fragment, memo, type ReactNode } from "react";
import { boardMentions, parseAppLink, parseManualLink, placeMentions, trimUrl, webUrl, type Source, type WebUrl } from "@rig/core";
import { CopyButton } from "../../components/Copy";
import { openManualLink } from "../../manuals/viewerState";
import type { BoardLinks } from "../board/boardStage";
import { PlaceLink, WebLink } from "./links";

/**
 * Rig's answers are written in a little Markdown: paragraphs split by a blank line, "- " or "1. " lists with one list
 * inside another, small tables, ``` code, **bold** labels, *emphasis*, `code` and [links](https://…). This draws that
 * much, and shows anything else as the words it is. It works on a half-streamed answer too: a list item shows as soon
 * as its line starts, and bold that hasn't closed yet runs to the end of what has arrived.
 */
export type List = { kind: "ul" | "ol"; items: Item[]; start?: number };
export type Item = { text: string; sub?: List };
export type Align = "left" | "right" | "center";
export type Block =
  | { kind: "p"; text: string; heading?: boolean }
  | List
  | { kind: "code"; text: string }
  | { kind: "table"; head: string[]; rows: string[][]; align: Align[] };

const bullet = /^(\s*)[-*•+]\s+(.*)$/;
const numbered = /^(\s*)(\d{1,3})[.)]\s+(.*)$/;
const heading = /^\s*#{1,6}\s+(.*)$/;
const fence = /^\s*(`{3,}|~{3,})\s*[\w+#.-]*\s*$/;
const rule = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/** A table row's cells; a \| inside one is a bar. */
const cells = (line: string) => line.trim().replace(/^\||(?<!\\)\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));

/** `live`: more is coming, so a table whose second line isn't here yet waits rather than flashing by as bars. */
export function answerBlocks(text: string, live = false): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: List | null = null;
  let base = 0;
  let gap = false;
  const endPara = () => { if (para.length) blocks.push({ kind: "p", text: para.join(" ") }); para = []; };
  const endList = () => { if (list) blocks.push(list); list = null; };
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i], line = raw.trim();
    if (!line) { endPara(); gap = true; continue; }
    const f = fence.exec(raw);
    if (f) {
      endPara(); endList();
      const from = i + 1;
      for (i = from; i < lines.length && !lines[i].trim().startsWith(f[1]); i++);
      const body = lines.slice(from, i);
      const pad = Math.min(...body.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
      blocks.push({ kind: "code", text: body.map((l) => l.slice(Number.isFinite(pad) ? pad : 0)).join("\n") });
      gap = false;
      continue;
    }
    if (line.includes("|")) {
      const next = lines[i + 1];
      if (next?.includes("-") && next.includes("|") && rule.test(next)) {
        endPara(); endList();
        const head = cells(line);
        const align = cells(next).map((c): Align => (/^:-+:$/.test(c) ? "center" : /-:$/.test(c) ? "right" : "left"));
        const rows: string[][] = [];
        for (i += 2; i < lines.length && lines[i].includes("|"); i++) rows.push(head.map((_, k) => cells(lines[i])[k] ?? ""));
        i--;
        blocks.push({ kind: "table", head, rows, align });
        gap = false;
        continue;
      }
      if (live && line.startsWith("|") && i >= lines.length - 2) continue;
    }
    const b = bullet.exec(raw);
    const n = b ? null : numbered.exec(raw);
    if (b || n) {
      const kind = b ? "ul" : "ol";
      const indent = (b ?? n!)[1].replace(/\t/g, "  ").length;
      const item: Item = { text: (b ? b[2] : n![3]).trim() };
      const fresh = (): List => (kind === "ol" ? { kind, items: [item], start: Number(n![2]) } : { kind, items: [item] });
      endPara();
      const l = list as List | null;
      if (l && indent >= base + 2) {
        const up = l.items[l.items.length - 1];
        if (up.sub) up.sub.items.push(item); else up.sub = fresh();
      } else if (l && l.kind === kind) l.items.push(item);
      // A blank line between items of the same kind keeps one list; anything else starts a new one.
      else { endList(); list = fresh(); base = indent; }
    } else if (heading.test(raw)) {
      endPara(); endList();
      blocks.push({ kind: "p", text: heading.exec(raw)![1].trim(), heading: true });
    } else if (list && !gap) {
      // A line right under an item, with no blank line between, carries that item on.
      const last = (list as List).items[(list as List).items.length - 1];
      const to = last.sub ? last.sub.items[last.sub.items.length - 1] : last;
      to.text += ` ${line}`;
    } else {
      endList();
      para.push(line);
    }
    gap = false;
  }
  endPara(); endList();
  return blocks;
}

/** [words](address) from the start of `s`, with an address that may hold brackets of its own. */
const LINK = /^\[([^\]\n]+)\]\(<?((?:[^\s()<>]|\([^\s()]*\))+)>?(?:\s+"[^"]*")?\)/;
const BARE = /^https:\/\/[^\s<>"'`|\\^{}[\]]+/i;

/** A line without its **bold**, *emphasis*, `code` and link marks: a link's address follows its words. */
const unmarked = (s: string) => s
  .replace(new RegExp(LINK.source.slice(1), "g"), (_, words: string, url: string) => (webUrl(url) && !words.includes(url) ? `${words} (${url})` : words))
  .replace(/\*\*|`/g, "").replace(/(^|[^\w*])\*(?=\S)([^*]*?\S)\*(?![\w*])/g, "$1$2");

const plainList = (l: List, pad = ""): string => l.items.map((it, k) =>
  `${pad}${l.kind === "ul" ? "-" : `${(l.start ?? 1) + k}.`} ${unmarked(it.text)}${it.sub ? `\n${plainList(it.sub, `${pad}   `)}` : ""}`).join("\n");

/** An answer as plain text, to copy: its paragraphs, lists, tables and code as they read, without the marks. */
export function plainAnswer(text: string): string {
  return answerBlocks(text).map((b) => b.kind === "p" ? unmarked(b.text)
    : b.kind === "code" ? b.text
    : b.kind === "table" ? [b.head, ...b.rows].map((r) => r.map(unmarked).join("\t")).join("\n")
    : plainList(b)).join("\n\n");
}

/** Turns the words of a line into what's drawn for them, such as header names that show on the board. */
type Linker = (text: string) => ReactNode;

/**
 * **bold**, *emphasis*, `code` and links inside a line; every other character is shown as it is. With `at`, the line is
 * being written in front of the person: each word is its own element so it can fade in, keyed by where it sits in the
 * line. Board names and Rig's own places become buttons once the line is written.
 */
export function inline(s: string, link?: Linker, at?: number): ReactNode[] {
  const out: ReactNode[] = [];
  let buf = "";
  let from = 0;
  const key = (i: number) => at === undefined ? out.length : `${at + i}`;
  const flush = () => {
    if (!buf) return;
    if (at !== undefined) for (const w of buf.matchAll(/\S+\s*|\s+/g)) out.push(<span key={`w${at + from + w.index}`} className="word">{w[0]}</span>);
    else out.push(link ? <Fragment key={out.length}>{link(buf)}</Fragment> : buf);
    buf = "";
  };
  const add = (c: string, i: number) => { if (!buf) from = i; buf += c; };
  const sub = (inner: string, i: number) => inline(inner, link, at === undefined ? undefined : at + i);
  const named = (t: string) => link && at === undefined ? link(t) : t;
  const web = (a: WebUrl, i: number, words?: string) => { flush(); out.push(<WebLink key={key(i)} at={a} words={words} />); };
  let i = 0;
  while (i < s.length) {
    if (s[i] === "[") {
      const m = LINK.exec(s.slice(i));
      if (m) {
        const place = parseAppLink(m[2]), a = place ? null : webUrl(m[2]);
        const words = m[1].replace(/\*\*|`/g, "");
        if (place) { flush(); out.push(<PlaceLink key={key(i)} link={place}>{words}</PlaceLink>); }
        else if (a) web(a, i, words);
        // An address Rig never links: the words, then the address as text, so nothing is hidden.
        else for (const c of `${words} (${m[2]})`) add(c, i);
        i += m[0].length;
        continue;
      }
      // Half a link while the answer comes in: its words, without the address so far.
      const half = at === undefined ? null : /^\[([^\]\n]+)\]\([^\s)]*$/.exec(s.slice(i));
      if (half) { for (const c of half[1]) add(c, i); break; }
    }
    if ((s[i] === "h" || s[i] === "H") && !/\w/.test(s[i - 1] ?? "")) {
      const url = trimUrl(BARE.exec(s.slice(i))?.[0] ?? ""), a = url && webUrl(url);
      if (a && !(at !== undefined && i + url.length >= s.length)) { web(a, i); i += url.length; continue; }
    }
    if (s[i] === "`") {
      const j = s.indexOf("`", i + 1);
      if (j > i + 1) { flush(); out.push(<code key={key(i)}>{named(s.slice(i + 1, j))}</code>); i = j + 1; continue; }
    }
    if (s.startsWith("**", i)) {
      const j = s.indexOf("**", i + 2);
      const inner = j < 0 ? s.slice(i + 2) : s.slice(i + 2, j);
      if (inner.trim()) { flush(); out.push(<strong key={key(i)}>{sub(inner, i + 2)}</strong>); i = j < 0 ? s.length : j + 2; continue; }
      // "**" with nothing after it yet (still streaming) or nothing inside: drop the marks.
      if (j < 0 || j === i + 2) { i = j < 0 ? s.length : j + 2; continue; }
    }
    if (s[i] === "*" && s[i + 1] && /\S/.test(s[i + 1]) && s[i + 1] !== "*" && !/\w/.test(s[i - 1] ?? "")) {
      const j = s.indexOf("*", i + 1);
      if (j > i + 1 && /\S/.test(s[j - 1]) && s[j + 1] !== "*" && !/\w/.test(s[j + 1] ?? "")) {
        flush(); out.push(<em key={key(i)}>{sub(s.slice(i + 1, j), i + 1)}</em>); i = j + 1; continue;
      }
    }
    add(s[i], i);
    i++;
  }
  flush();
  return out;
}

/** What an answer's words can point at: names on the PC's board, and the manual pages it used. */
export interface Points { board?: BoardLinks | null; pages?: ReadonlyMap<number, string> }

/** The manual pages an answer used, by number: only where one manual has that page, so "page 9" can't open the wrong one. */
export function pagesOf(sources: Source[] | undefined): ReadonlyMap<number, string> | undefined {
  const at = new Map<number, string>(), twice = new Set<number>();
  for (const s of sources ?? []) {
    const l = parseManualLink(s.url);
    if (!l?.page) continue;
    if (at.has(l.page) && at.get(l.page) !== s.url) twice.add(l.page);
    at.set(l.page, s.url!);
  }
  for (const n of twice) at.delete(n);
  return at.size ? at : undefined;
}

/** Board names ("F_PANEL") that show on the board, Rig's own places ("the Devices tab"), and "page 9" of the manual used. */
function linker({ board, pages }: Points): Linker {
  return (text) => {
    const found: { start: number; end: number; node: ReactNode }[] = [
      ...(board ? boardMentions(text, board.items) : []).map((m) => ({ ...m, node: <button key={m.start} type="button" className="linkish board-name" title="Show on board" aria-label={`${m.text}: show on board`} onClick={() => board!.show(m.item.id)}>{m.text}</button> })),
      ...placeMentions(text).map((m) => ({ ...m, node: <PlaceLink key={m.start} link={m.link}>{m.text}</PlaceLink> })),
      ...(pages ? [...text.matchAll(/\bpage (\d{1,4})\b/gi)] : []).flatMap((m) => {
        const url = pages!.get(Number(m[1]));
        return url ? [{ start: m.index, end: m.index + m[0].length, node: <button key={m.index} type="button" className="web-link" title="Open this page of the manual" onClick={() => openManualLink(url)}>{m[0]}</button> }] : [];
      }),
    ].sort((a, b) => a.start - b.start);
    if (!found.length) return text;
    const out: ReactNode[] = [];
    let at = 0;
    for (const m of found) {
      if (m.start < at) continue;
      out.push(text.slice(at, m.start), m.node);
      at = m.end;
    }
    out.push(text.slice(at));
    return out;
  };
}

/** One line of an answer. Kept as it is while later lines stream in, so only the line being written draws again. */
export const Line = memo(function Line({ text, live, board, pages }: Points & { text: string; live?: boolean }) {
  return <>{inline(text, linker({ board, pages }), live ? 0 : undefined)}</>;
});

function ListView({ list: b, inner, ...line }: { list: List; inner?: boolean; live?: boolean } & Points) {
  const items = b.items.map((it, k) => <li key={k}><Line text={it.text} {...line} />{it.sub && <ListView list={it.sub} inner {...line} />}</li>);
  const cls = `answer-list${inner ? " inner" : ""}`;
  return b.kind === "ul" ? <ul className={cls}>{items}</ul> : <ol className={cls} start={b.start && b.start !== 1 ? b.start : undefined}>{items}</ol>;
}

/** A cell this short, like a date or a time, stays on one line; the table scrolls sideways rather than breaking it. */
const ONE_LINE_CHARS = 14;

/**
 * An answer from Rig, drawn as paragraphs, lists, tables and code. With `board`, names on the PC's board show it there.
 * `live` while it's being written in front of the person, so new words fade in.
 */
export function Answer({ text, live, board, pages }: Points & { text: string; live?: boolean }) {
  const line = { live, board, pages };
  return (
    <>
      {answerBlocks(text, live).map((b, i) => {
        if (b.kind === "p") return <p key={i} className={b.heading ? "answer-head" : undefined}><Line text={b.text} {...line} /></p>;
        if (b.kind === "code") return <div key={i} className="answer-code"><pre tabIndex={0}><code>{b.text}</code></pre>{!live && b.text.trim() && <CopyButton icon text={b.text} what="the code" className="btn ghost sm msg-act" />}</div>;
        if (b.kind === "table") {
          return (
            <div key={i} className="answer-table" role="region" aria-label="Table" tabIndex={0}>
              <table>
                <thead><tr>{b.head.map((c, k) => <th key={k} scope="col" style={{ textAlign: b.align[k] }}><Line text={c} {...line} /></th>)}</tr></thead>
                <tbody>{b.rows.map((r, n) => <tr key={n}>{r.map((c, k) => <td key={k} className={c.length <= ONE_LINE_CHARS ? "is-short" : undefined} style={{ textAlign: b.align[k] }}><Line text={c} {...line} /></td>)}</tr>)}</tbody>
              </table>
            </div>
          );
        }
        return <ListView key={i} list={b} {...line} />;
      })}
    </>
  );
}
