// The manual pages the chat quotes.

/** One page of a read manual that matched a search, best first. */
export interface PageMatch { manualId: string; title: string; model: string; part: string; page: number; text: string; snippet: string }

/** "ROG STRIX B650-A GAMING WIFI manual": short enough for a source chip. */
export function shortTitle(m: { model: string; title: string }): string {
  const base = m.model.length > 34 ? `${m.model.slice(0, 33).trimEnd()}…` : m.model;
  return `${base} manual`;
}

/** About `max` characters of a page around the first word of the question it contains. */
export function excerpt(text: string, query: string, max = 1500): string {
  if (text.length <= max) return text;
  const lower = text.toLowerCase();
  const words = query.toLowerCase().split(/[^\p{L}\p{N}_]+/u).filter((w) => w.length > 2);
  const at = words.map((w) => lower.indexOf(w)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, Math.min(at - Math.floor(max / 3), text.length - max));
  return `${start > 0 ? "…" : ""}${text.slice(start, start + max)}${start + max < text.length ? "…" : ""}`;
}
