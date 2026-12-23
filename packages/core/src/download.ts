// Downloading a maker's file: the download native op. Rig fetches it itself
// from a host on its own list (rules/downloads.json), over https, keeps it in
// its own downloads folder under a name it picks, checks the maker's checksum
// when the page gave one, and checks who signed it. It never runs it.
// Download.cs in the helper makes the same checks, and the ones only it can:
// each redirect, the size, the checksum and the signatures.

import type { NativeRule, Touch } from "./change";
import type { DiffRow } from "./model";
import table from "./rules/downloads.json";

export const DOWNLOADS: { hosts: string[]; signers: string[]; folder: string; maxBytes: number; kinds: string[] } = table;

export interface DownloadOp {
  name: "download";
  /** The file's address as Rig keeps it: https, a host from Rig's list, no sign-in, no port. */
  url: string;
  /** The SHA-256 the maker's page lists for the file, 64 hex digits in lower case, when it lists one. */
  sha256?: string;
  /** Claude's plain words for the file, shown labelled as Claude's. */
  what: string;
}

export const DOWNLOAD_WORDS = {
  url: `A download needs the file's own https address on a maker's site Rig knows, ending in the file's name (${table.kinds.join(", ")}).`,
  host: "Rig only downloads from the makers' own sites on its list.",
  sha256: "A checksum is the SHA-256 the maker's page lists: 64 characters, 0-9 and a-f.",
  what: "A download needs a few plain words on what the file is.",
  tier: "Rig downloads the file from the maker's own site, checks it and keeps it. It never runs it. Undo deletes what Rig kept.",
  notSeen: "Rig can only use an address it read on a maker's page in this answer. Read the maker's page first, and use the address exactly as the page gives it.",
  before: "Not downloaded yet",
  /** What the helper answers after Cancel (Downloader.Cancelled in helper/RigHelper/Download.cs). */
  cancelled: "You cancelled the download. Nothing was kept.",
} as const;

const HOSTS = new Set(table.hosts);
/** What an address may hold after the host. No backslash, space, quote or anything outside ASCII, so every reader sees the same address. */
const ADDRESS = /^https:\/\/([a-z0-9.-]{1,253})(\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*)?(\?[A-Za-z0-9._~!$&'()*+,;=:@%/?-]*)?$/;
const MAX_URL = 2000;
/** Names Windows keeps for devices, whatever comes after the first dot. */
const DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/** An address on one of the makers' hosts, as Rig keeps it. Only `makerUrl` makes one. */
export interface MakerUrl { url: string; host: string; path: string }

/**
 * The address as Rig keeps it, or null when Rig won't fetch from it or link to it: anything but https, a host that isn't
 * on the list letter for letter, a sign-in or a port in front of the host, or a character that reads differently to
 * different programs. The scheme and host are lowered and a #fragment is dropped; nothing else is rewritten.
 */
export function makerUrl(text: unknown): MakerUrl | null {
  if (typeof text !== "string" || text.length > MAX_URL) return null;
  const hash = text.indexOf("#");
  const whole = hash < 0 ? text : text.slice(0, hash);
  const end = /^https:\/\/[^/?]*/i.exec(whole)?.[0].length;
  if (!end) return null;
  const m = ADDRESS.exec(whole.slice(0, end).replace(/[A-Z]/g, (c) => c.toLowerCase()) + whole.slice(end));
  if (!m || !HOSTS.has(m[1])) return null;
  const path = m[2] || "/";
  // A dot part or a coded slash or dot would let the path name another file than the one it reads as.
  if (path.split("/").some((part) => part === "." || part === "..") || /%(2e|2f|5c|00)/i.test(path)) return null;
  return { url: `https://${m[1]}${path}${m[3] ?? ""}`, host: m[1], path };
}

/** The name Rig keeps the file under: the address's last part, with anything but letters, digits, dot, dash and underscore made an underscore. Null when it isn't a kind Rig keeps. */
export function downloadFileName(path: string): string | null {
  const last = path.slice(path.lastIndexOf("/") + 1);
  const name = last.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^[._-]+/, "").slice(-80).replace(/^[._-]+/, "");
  const end = name.slice(name.lastIndexOf(".")).toLowerCase();
  if (!name.includes(".") || name.length <= end.length || !table.kinds.includes(end)) return null;
  return DEVICE.test(name.slice(0, name.indexOf("."))) ? null : name;
}

/** Where Rig keeps the file, and the folder it unpacks a .zip into. Rig's own choice from the address, never the model's. */
export function downloadPlace(op: Pick<DownloadOp, "url">): { host: string; file: string; folder?: string } | null {
  const at = makerUrl(op.url);
  const name = at && downloadFileName(at.path);
  if (!at || !name) return null;
  const file = `${table.folder}\\${at.host}\\${name}`;
  return { host: at.host, file, ...(name.toLowerCase().endsWith(".zip") ? { folder: file.slice(0, -4) } : {}) };
}

const WHAT = /^[\x20-\x7e]{1,120}$/;

/** The op as Rig keeps and fingerprints it, or what is wrong with it in plain words. */
export function canonicalDownload(raw: Record<string, unknown>): DownloadOp | string {
  const at = makerUrl(raw.url);
  if (!at) return typeof raw.url === "string" && /^https:\/\/[a-z0-9.-]+(\/|$)/i.test(raw.url) && !HOSTS.has(/^https:\/\/([^/]*)/i.exec(raw.url)![1].toLowerCase()) ? DOWNLOAD_WORDS.host : DOWNLOAD_WORDS.url;
  if (!downloadFileName(at.path)) return DOWNLOAD_WORDS.url;
  if (raw.sha256 !== undefined && raw.sha256 !== null && (typeof raw.sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(raw.sha256))) return DOWNLOAD_WORDS.sha256;
  if (typeof raw.what !== "string" || !WHAT.test(raw.what) || !raw.what.trim()) return DOWNLOAD_WORDS.what;
  return { name: "download", url: at.url, ...(typeof raw.sha256 === "string" ? { sha256: raw.sha256.toLowerCase() } : {}), what: raw.what };
}

export const downloadRule: NativeRule<DownloadOp> = {
  canonical: canonicalDownload,
  tier: () => 2,
  reasons: (op) => [DOWNLOAD_WORDS.tier, ...(op.sha256 ? [] : ["The maker's page gave no checksum, so Rig goes by the file's signature alone."])],
  title: (op) => `Downloaded ${downloadPlace(op)!.file.split("\\").pop()} from ${downloadPlace(op)!.host}`,
  // A download can be far bigger than a snapshot holds, so these are named, not snapshotted: the op's own undo deletes
  // exactly what it wrote, by checksum.
  touches: (op): Touch[] => {
    const place = downloadPlace(op)!;
    return [place.file, ...(place.folder ? [place.folder] : [])].map((name) => ({ kind: "other", name }));
  },
  rows: (op, before, after): DiffRow[] => [[downloadPlace(op)!.file, before?.trim() || DOWNLOAD_WORDS.before, after?.trim() || "Downloaded, checked and kept"]],
};

/** Every https address in a page's text that Rig would fetch from or link to, as Rig keeps them. */
export function makerUrlsIn(text: string): string[] {
  const found = new Set<string>();
  // A page's HTML writes & in an address as &amp;; the address the page gives, and Claude copies, has a plain &.
  for (const m of text.replaceAll("&amp;", "&").matchAll(/https:\/\/[^\s"'<>()[\]{}\\^`|]+/gi)) {
    const at = makerUrl(m[0].replace(/[.,;:!?*_~]+$/, ""));
    if (at) found.add(at.url);
  }
  return [...found];
}

/** A link Rig shows under an answer's steps: a page or file on a maker's own site. */
export interface MakerLink { label: string; url: string }

export const MAX_LINKS = 4;

/** The links Rig will show, each with its address as Rig keeps it; anything else is dropped. The app runs this again before it draws them. */
export function makerLinks(raw: unknown): MakerLink[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((l): MakerLink[] => {
    const at = makerUrl((l as { url?: unknown } | null)?.url);
    const label = (l as { label?: unknown } | null)?.label;
    return at && typeof label === "string" && WHAT.test(label) && label.trim() ? [{ label: label.trim().slice(0, 60), url: at.url }] : [];
  }).slice(0, MAX_LINKS);
}
