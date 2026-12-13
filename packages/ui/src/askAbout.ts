import { askContextId, type AskContext, type Issue, type Part, type PCEvent } from "@rig/core";

/** A chip's words: whole words, cut short with an ellipsis. Temperatures stay in °C here; the chip shows them in the person's unit. */
function short(text: string, max = 48): string {
  const s = text.replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, "")}…`;
}

/** What a question is about, by Rig's own ids, each with the words its chip shows. */
export const askAbout = {
  part: (id: string, part: Pick<Part, "type" | "temp">, withTemp = false): AskContext => {
    const temp = withTemp && part.temp != null ? Math.round(part.temp) : undefined;
    return { kind: "part", part: id, label: short(temp === undefined ? part.type : `${part.type}, ${temp}°C`), ...(temp === undefined ? {} : { temp }) };
  },
  range: (from: number, to: number, name: string, part?: string): AskContext => ({ kind: "range", from, to, label: short(name), ...(part ? { part } : {}) }),
  /** `when` is how the list shows its time, like "Nov 18, 9:02 PM". */
  event: (e: Pick<PCEvent, "t" | "source" | "id">, when: string): AskContext => ({ kind: "event", at: e.t, source: e.source, eventId: e.id, label: short(`${when}, ${e.source}`, 56) }),
  recording: (id: string, name: string): AskContext => ({ kind: "recording", id, label: short(name) }),
  change: (id: string, title: string): AskContext => ({ kind: "change", id, label: short(title) }),
  manualPage: (manualId: string, title: string, page?: number): AskContext =>
    ({ kind: "manualPage", manualId, label: page ? `${short(title, 36)}, page ${page}` : short(title), ...(page ? { page } : {}) }),
  game: (id: string, name: string): AskContext => ({ kind: "game", id, label: short(name) }),
  upgrade: (part: string, title: string, item?: string): AskContext => ({ kind: "upgrade", part, label: short(title), ...(item ? { item } : {}) }),
  finding: (i: Pick<Issue, "id" | "title"> & { part?: string }): AskContext => ({ kind: "finding", id: askContextId(i.id), label: short(i.title), ...(i.part ? { part: i.part } : {}) }),
};
