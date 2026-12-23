// The web addresses in an answer. The AI writes an answer's words, so an address in them is only as good as what it read:
// Rig opens one in a press when the answer really read that page, and shows any other whole and asks first. Nothing opens
// without a press.

/** An https address Rig can show and open. Only `webUrl` makes one. */
export interface WebUrl { url: string; host: string }

const MAX_URL = 2000;

/**
 * The address as the browser would open it, or null for one Rig never links: anything but https, one with a sign-in or a
 * port in front of the page, a bare number or a name that isn't plain letters (a look-alike), or odd characters.
 */
export function webUrl(text: unknown): WebUrl | null {
  if (typeof text !== "string" || text.length > MAX_URL || !/^https:\/\/[\x21-\x7e]+$/i.test(text) || /[\\"<>^`{|}]/.test(text)) return null;
  let u: URL;
  try { u = new URL(text); } catch { return null; }
  const host = u.hostname;
  if (u.protocol !== "https:" || u.username || u.password || u.port || !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(host) || /(?:^|\.)xn--/.test(host)) return null;
  return { url: u.href, host };
}

/** Two addresses of the same page, whatever part of it they point at. */
const pageOf = (url: string) => { const at = webUrl(url); return at && at.url.replace(/#.*$/, "").replace(/\/$/, ""); };

/** Whether an answer that read these addresses read this page. */
export function wasRead(url: string, read: Iterable<string | undefined>): boolean {
  const at = pageOf(url);
  if (!at) return false;
  for (const r of read) if (r && pageOf(r) === at) return true;
  return false;
}

const HOST_IN = /(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?=[/:?#\s]|$)/gi;
/** Endings that read as a file's name ("setup.exe"), not a site's. */
const FILE_END = /\.(?:exe|msi|zip|pdf|dll|sys|inf|txt|log|ini|cfg|json|xml|bat|cmd|reg|iso|cab)$/i;
const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");

/**
 * The words to show for a link: its own, unless they name another site than the one it opens. Then the address itself,
 * so a link never says one place and opens another.
 */
export function linkWords(words: string, at: WebUrl): string {
  const said = words.trim();
  const named = [...said.matchAll(HOST_IN)].map((m) => m[1]).filter((h) => !FILE_END.test(h) && /[a-z]/i.test(h));
  const same = (h: string) => bare(at.host) === bare(h) || bare(at.host).endsWith(`.${bare(h)}`);
  return said && named.every(same) ? said : shortUrl(at);
}

/** An address as a line shows it: no https:// or www., and cut at `max`. */
export function shortUrl(at: WebUrl, max = 48): string {
  const s = at.url.replace(/^https:\/\/(?:www\.)?/, "").replace(/\/$/, "");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Marks that end a sentence around an address rather than belong to it, and a bracket the address didn't open. */
export function trimUrl(raw: string): string {
  let s = raw;
  for (;;) {
    const was = s;
    s = s.replace(/[.,;:!?*_~'"]+$/, "");
    if (s.endsWith(")") && (s.match(/\(/g)?.length ?? 0) < (s.match(/\)/g)?.length ?? 0)) s = s.slice(0, -1);
    if (s === was) return s;
  }
}

/** A page's title made short for a list of sources: what's before the site's own name and slogan. */
export function shortTitle(title: string, max = 56): string {
  const t = title.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const first = t.split(/\s+[|–—·-]\s+/)[0];
  const s = first.length >= 12 && first.length < t.length ? first : t;
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1), space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:&-]+$/, "")}…`;
}
