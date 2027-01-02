// "Show me the page in my manual about the front panel": one page of a manual Rig has read, with the name asked about ringed.

import { manualKinds, manualLink, type Manual } from "../manuals";
import { diagramLabels } from "../diagrams";
import { none, textOf, type Built, type VisualData, type VisualInput, type VisualKind } from "./data";
import type { PageVisual } from "./types";
import { visualText } from "./words";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The words as a whole name on one line, any case: "M2_1" isn't found inside "M2_10". */
export const nameOnPage = (find: string) => new RegExp(`(?<![\\p{L}\\p{N}_])${find.trim().split(/\s+/).map(escape).join("[ \\t]+")}(?![\\p{L}\\p{N}_])`, "iu");

/**
 * What the manual is for, in Rig's words. Its own title comes from a file or a website, and what's drawn is told to
 * Claude again on later turns, so the title stays out of it.
 */
const nameOf = (m: Manual) => { const k = manualKinds.find((x) => x.kind === m.kind); return k && k.kind !== "other" ? `${k.label} manual` : "Manual"; };
const pagesOf = (m: Manual) => `${m.id}, for ${m.kind}${m.diagrams.length ? `, with ${m.diagrams.map((x) => `${diagramLabels[x.kind]} on page ${x.page}`).join(", ")}` : ""}`;

async function build(input: VisualInput, d: VisualData): Promise<Built> {
  const read = d.manuals.filter((m) => m.indexed), id = textOf(input.manual_id, 200), m = id ? d.manuals.find((x) => x.id === id) : read.length === 1 ? read[0] : undefined;
  const have = read.length ? `The manuals Rig has read: ${read.map(pagesOf).join("; ")}.` : "They can add one on the part's Manual tab in My PC.";
  if (!d.manuals.length) return none("Rig has no manual for this PC yet, so there's no page to show. You can add one on a part's Manual tab in My PC.");
  if (!m) return none(id ? "That manual isn't on this PC any more." : "Rig needs to know which manual to open.", have);
  const name = nameOf(m);
  if (!m.indexed) return none(`Rig hasn't read the ${name.toLowerCase()} yet, so it can't find a page in it.`, "They can open it, and have Rig read it, on the part's Manual tab in My PC.");
  const n = typeof input.page === "number" && Number.isInteger(input.page) ? input.page : undefined;
  if (n === undefined) return none("Rig needs to know which page to show.", `Find it with search_manuals first. ${have}`);
  const page = n > 0 ? await d.manualPage(m.id, n) : null;
  if (!page) return none(m.pageCount && (n > m.pageCount || n < 1) ? `The ${name.toLowerCase()} has ${m.pageCount} pages, so there's no page ${n}.` : `Rig has no page ${n} of the ${name.toLowerCase()}.`, have);
  const asked = textOf(input.find, 60), found = asked ? nameOnPage(asked).exec(page.text)?.[0] : undefined;
  if (asked && !found) return none(`${asked} isn't printed on page ${n} of the ${name.toLowerCase()}.`, "Search the manual for the page it's on, or leave find out to show this page whole.");
  const label = m.diagrams.find((x) => x.page === n)?.kind;
  const visual: PageVisual = {
    kind: "page", title: name, sub: `Page ${n}${label ? `, ${diagramLabels[label].replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}` : ""}`,
    manualId: m.id, page: n, ...(found ? { find: found } : {}), open: manualLink(m.id, n),
  };
  return { visual, says: visualText(visual, d) };
}

export const manualPage: VisualKind = {
  what: "manual_page",
  answers: "Show me the page in my manual about something. What does the manual's own drawing look like? When they only want to know where something is or which pin is which, use board or pins instead.",
  fields: ["manual_id", "page", "find"],
  takes: "manual_id and page: the page search_manuals or the PC block's diagrams give. find: a name printed on that page to ring, like F_PANEL, exactly as printed. Leave it out for the whole page.",
  build,
};
