import { Fragment, memo, type ReactNode } from "react";
import { boardMentions } from "@rig/core";
import type { BoardLinks } from "../board/boardStage";

/**
 * Rig's answers are written in a little Markdown: paragraphs split by a blank line, "- " or "1. " lists,
 * **bold** labels, *emphasis* and `code`. This draws that much as real paragraphs and lists, and shows
 * anything else as the words it is. It works on a half-streamed answer too: a list item shows as soon as
 * its line starts, and bold that hasn't closed yet runs to the end of what has arrived.
 */
export type Block =
  | { kind: "p"; text: string; heading?: boolean }
  | { kind: "ul" | "ol"; items: string[]; start?: number };

const bullet = /^\s*[-*•+]\s+(.*)$/;
const numbered = /^\s*(\d{1,3})[.)]\s+(.*)$/;
const heading = /^\s*#{1,6}\s+(.*)$/;

export function answerBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: Extract<Block, { kind: "ul" | "ol" }> | null = null;
  let gap = false;
  const endPara = () => { if (para.length) blocks.push({ kind: "p", text: para.join(" ") }); para = []; };
  const endList = () => { if (list) blocks.push(list); list = null; };
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) { endPara(); gap = true; continue; }
    const b = bullet.exec(raw);
    const n = b ? null : numbered.exec(raw);
    if (b || n) {
      const kind = b ? "ul" : "ol";
      const item = (b ? b[1] : n![2]).trim();
      endPara();
      // A blank line between items of the same kind keeps one list; anything else starts a new one.
      if (!list || list.kind !== kind) {
        endList();
        list = kind === "ol" ? { kind, items: [], start: Number(n![1]) } : { kind, items: [] };
      }
      list.items.push(item);
    } else if (heading.test(raw)) {
      endPara(); endList();
      blocks.push({ kind: "p", text: heading.exec(raw)![1].trim(), heading: true });
    } else if (list && !gap) {
      // A line right under an item, with no blank line between, carries that item on.
      list.items[list.items.length - 1] += ` ${line}`;
    } else {
      endList();
      para.push(line);
    }
    gap = false;
  }
  endPara(); endList();
  return blocks;
}

/** A line without its **bold**, *emphasis* and `code` marks. */
const unmarked = (s: string) => s.replace(/\*\*|`/g, "").replace(/(^|[^\w*])\*(?=\S)([^*]*?\S)\*(?![\w*])/g, "$1$2");

/** An answer as plain text, to copy: its paragraphs and lists as they read, without the marks. */
export function plainAnswer(text: string): string {
  return answerBlocks(text).map((b) => b.kind === "p" ? unmarked(b.text)
    : b.items.map((it, k) => `${b.kind === "ul" ? "-" : `${(b.start ?? 1) + k}.`} ${unmarked(it)}`).join("\n")).join("\n\n");
}

/** Turns the words of a line into what's drawn for them, such as header names that show on the board. */
type Linker = (text: string) => ReactNode;

/**
 * **bold**, *emphasis* and `code` inside a line; every other character is shown as it is. With `at`, the line is being
 * written in front of the person: each word is its own element so it can fade in, keyed by where it sits in the line.
 * Board names become buttons once the line is written.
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
  let i = 0;
  while (i < s.length) {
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

/** Header and slot names on the PC's board ("F_PANEL", "CPU_FAN") as buttons that show them on the board. */
function boardLinker(board: BoardLinks): Linker {
  return (text) => {
    const found = boardMentions(text, board.items);
    if (!found.length) return text;
    const out: ReactNode[] = [];
    let at = 0;
    for (const m of found) {
      out.push(text.slice(at, m.start));
      out.push(<button key={m.start} type="button" className="linkish board-name" title="Show on board" aria-label={`${m.text}: show on board`} onClick={() => board.show(m.item.id)}>{m.text}</button>);
      at = m.end;
    }
    out.push(text.slice(at));
    return out;
  };
}

/** One line of an answer. Kept as it is while later lines stream in, so only the line being written draws again. */
const Line = memo(function Line({ text, live, board }: { text: string; live?: boolean; board?: BoardLinks | null }) {
  return <>{inline(text, board ? boardLinker(board) : undefined, live ? 0 : undefined)}</>;
});

/**
 * An answer from Rig, drawn as paragraphs and lists. With `board`, names on the PC's board show it there. `live` while
 * it's being written in front of the person, so new words fade in.
 */
export function Answer({ text, board, live }: { text: string; board?: BoardLinks | null; live?: boolean }) {
  return (
    <>
      {answerBlocks(text).map((b, i) => {
        if (b.kind === "p") return <p key={i} className={b.heading ? "answer-head" : undefined}><Line text={b.text} live={live} board={board} /></p>;
        const items = b.items.map((it, k) => <li key={k}><Line text={it} live={live} board={board} /></li>);
        return b.kind === "ul"
          ? <ul key={i} className="answer-list">{items}</ul>
          : <ol key={i} className="answer-list" start={b.start && b.start !== 1 ? b.start : undefined}>{items}</ol>;
      })}
    </>
  );
}
