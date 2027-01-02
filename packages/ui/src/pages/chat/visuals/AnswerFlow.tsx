// An answer's words with the visuals Rig drew for it, each where it came: what Rig wrote before it above, the rest below.
import { visualText, type ShownVisual, type TempUnit } from "@rig/core";
import { useTempText } from "../../../state";
import { Answer, type Points } from "../Answer";
import { VisualCard } from "./VisualCard";

type Piece = { text: string } | { shown: ShownVisual };

/** The words and visuals in order. A visual never splits a paragraph: it waits for the end of the one it came in. */
export function flowOf(text: string, visuals: readonly ShownVisual[]): Piece[] {
  const out: Piece[] = [];
  let from = 0;
  for (const shown of [...visuals].sort((a, b) => a.at - b.at)) {
    const end = text.indexOf("\n\n", Math.max(from, shown.at - 2)), to = shown.at <= from ? from : end < 0 ? text.length : end;
    if (text.slice(from, to).trim()) out.push({ text: text.slice(from, to) });
    out.push({ shown });
    from = to;
  }
  if (text.slice(from).trim()) out.push({ text: text.slice(from) });
  return out;
}

export function AnswerFlow({ text, visuals, live, ...points }: Points & { text: string; visuals: readonly ShownVisual[]; live?: boolean }) {
  const inUnit = useTempText();
  const pieces = flowOf(text, visuals);
  return <>{pieces.map((p, i) => ("shown" in p ? <VisualCard key={`v${i}`} visual={p.shown.visual} /> : <Answer key={`t${i}`} text={inUnit(p.text)} {...points} live={live && i === pieces.length - 1} />))}</>;
}

/** The answer to copy: a visual is its figures in words, where it stood. */
export function copyFlow(text: string, visuals: readonly ShownVisual[], unit: TempUnit): string {
  return flowOf(text, visuals).map((p) => ("shown" in p ? visualText(p.shown.visual, { now: Date.now(), unit }) : p.text.trim())).join("\n\n");
}
