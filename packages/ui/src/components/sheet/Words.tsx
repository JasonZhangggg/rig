// A value in words that wraps only where a person would: never inside a word, never between a number and its unit, or
// in a run of numbers like 16-18-18-38. One
// without a space in it, like a registry path, may go on after its own marks.
import { Fragment, type ReactNode } from "react";

const UNIT = "MHz|GHz|kHz|Hz|MT/s|GT/s|[KMGT]?B(?:/s)?|[KMG]bit/s|[KMG]b/s|Gbps|mW|W|Wh|mV|V|mA|A|rpm|%|ms|µs|ns|nm|mm²?|bytes?|bits?|hours?|days?|min|h|s|cores?|threads?|lanes?";
const WHOLE = new RegExp(`((?<![\\w.,])[+-]?\\d[\\d.,]*(?: × \\d[\\d.,]*)* (?:${UNIT})(?![\\w/])|(?<![\\w-])\\d+(?:-\\d+)+(?![\\w-]))`);
/** Longer than this, a word may not fit a line of its own in a narrow panel. */
const LONG = 24;
const joint = (word: string): ReactNode => (word.length <= LONG ? word : word.split(/(?<=[\\/_.,;:&=?{}])(?=.)/).map((x, i) => <Fragment key={i}>{i > 0 && <wbr />}{x}</Fragment>));

const jointed = (text: string): ReactNode => text.split(/( +)/).map((w, i) => <Fragment key={i}>{joint(w)}</Fragment>);

/** `draw`: how a stretch of it is drawn, where some of it is marked. */
export function Words({ text, draw }: { text: string; draw?: (s: string) => ReactNode }) {
  return <>{text.split(WHOLE).map((s, i) => (i % 2 ? <span key={i} className="nb">{draw ? draw(s) : s}</span> : <Fragment key={i}>{(draw ?? jointed)(s)}</Fragment>))}</>;
}
