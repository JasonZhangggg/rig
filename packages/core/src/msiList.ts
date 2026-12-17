// MSI's own list of a board's manuals. MSI's main site turns automatic readers away, but its China site answers the
// same support list its support page reads (www.msi.cn), and that list names every manual MSI has for the board:
// current boards' PDFs and older boards' zipped manuals alike, by language. Rig reads it once, picks the English
// manual, and asks MSI's download host for that file.

/** The host of MSI's public support list. */
export const MSI_LIST_HOST = "www.msi.cn";
/** The download host Rig asks for MSI's files; download.msi.com and download.msi.cn hold the same paths. */
export const MSI_FILES = "download-2.msi.com";
const MSI_FILE_HOSTS = new Set(["download-2.msi.com", "download.msi.com", "download.msi.cn"]);
/** MSI's manual folder: zipped older manuals sit at its top, PDFs in mb/ (and other part folders). */
const MSI_FOLDER = "/archive/mnu_exe/";

/** "MSI MAG B650 TOMAHAWK WIFI (MS-7D75)" -> "MAG-B650-TOMAHAWK-WIFI", MSI's product name in its addresses; null for a bare code. */
export function msiProduct(model: string): string | null {
  const m = model.replace(/\s+/g, " ").trim().replace(/^msi\s+/i, "").replace(/\s*\(\s*MS-[0-9A-Z]{4,5}\s*\)\s*$/i, "").trim();
  if (!m || /^MS-[0-9A-Z]{4,5}$/i.test(m)) return null;
  const slug = m.replace(/[^A-Za-z0-9+]+/g, "-").replace(/^-+|-+$/g, "");
  return slug || null;
}

/** The address of MSI's list of a board's manuals, or null when the model has no product name. */
export function msiManualList(model: string): string | null {
  const p = msiProduct(model);
  return p ? `https://${MSI_LIST_HOST}/api/v1/product/support/panel?product=${encodeURIComponent(p)}&type=manual` : null;
}

/**
 * A file in MSI's manual folder as plain https on one of its download hosts, with no query: its path under the
 * folder (E7B48v1.0.zip, mb/MAGB650TOMAHAWKWIFI.pdf), or null.
 */
export function msiFilePath(address: string): string | null {
  let u: URL;
  try { u = new URL(address.startsWith("//") ? `https:${address}` : address); } catch { return null; }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.port || u.username || u.password) return null;
  if (!MSI_FILE_HOSTS.has(u.hostname.toLowerCase()) || !u.pathname.startsWith(MSI_FOLDER)) return null;
  const rest = u.pathname.slice(MSI_FOLDER.length);
  return /^([a-z0-9_-]+\/)?[A-Za-z0-9._+-]+\.(pdf|zip)$/i.test(rest) && !/\.\./.test(rest) ? rest : null;
}

/** A manual in MSI's list, with the words of the entry around it: its language, version and date as the list gives them. */
export interface MsiFile { url: string; path: string; about: string }

/**
 * Every manual file in MSI's list, in the order it gives them. Like ASUS's list, the shape isn't relied on: any string
 * in the JSON that's a file in MSI's manual folder counts, and the other words of its entry say what it is.
 */
export function msiManualFiles(text: string): MsiFile[] {
  let json: unknown;
  try { json = JSON.parse(text); } catch { return []; }
  const out = new Map<string, MsiFile>();
  const wordsOf = (o: Record<string, unknown>) => Object.values(o)
    .filter((v) => (typeof v === "string" && !/^(https?:)?\/\//i.test(v)) || typeof v === "number").join(" ");
  const walk = (v: unknown, about: string, depth: number) => {
    if (depth > 12) return;
    if (typeof v === "string") {
      const path = msiFilePath(v.trim());
      if (path && !out.has(path)) out.set(path, { url: `https://${MSI_FILES}${MSI_FOLDER}${path}`, path, about: about.replace(/\s+/g, " ").trim() });
      return;
    }
    if (Array.isArray(v)) { for (const x of v) walk(x, about, depth + 1); return; }
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      const here = wordsOf(o);
      for (const x of Object.values(o)) walk(x, here, depth + 1);
    }
  };
  walk(json, "", 0);
  return [...out.values()];
}

const OTHER_LANGUAGE = /\b(asia|europe|euro|chinese|simplified|traditional|japanese|korean|french|german|spanish|italian|russian|polish|portuguese|turkish|czech|dutch|arabic|thai|vietnamese|indonesian|hungarian|ukrainian)\b|[぀-ヿ一-鿿가-힯]/i;
const LANGUAGE_TAG = /_(asia|euro|eu|sc|tc|cn|tw|jp|kr|ru|de|fr|es|it|pl|pt|tr)\b/i;

/**
 * How likely a file in MSI's list is the English board manual, higher first; 0 or less is no use. The list's own
 * "English" counts most. MSI's older names start with E for the English edition (E7B48v1.0.zip) and M for the
 * multi-language ones (M7B48v1.3_ASIA.zip); a newer name without either is the board's own name, which is English
 * unless a language tag follows it. A quick guide or a BIOS or driver guide counts against it.
 */
export function msiFileScore(f: MsiFile): number {
  const name = f.path.slice(f.path.lastIndexOf("/") + 1);
  const english = /\benglish\b/i.test(f.about) || /_(english|en)\.(pdf|zip)$/i.test(name);
  const other = !english && (OTHER_LANGUAGE.test(f.about) || LANGUAGE_TAG.test(name) || /^M[0-9A-Z]{4,5}v/i.test(name));
  let score = 4;
  if (english) score += 4;
  if (/^E[0-9A-Z]{4,5}v\d/i.test(name)) score += 2;
  if (other) score -= 6;
  if (/quick|\bqig\b|bios|driver|raid|declaration|release\s*note/i.test(`${f.about} ${name}`)) score -= 3;
  return score;
}

/** A file's version from its name (E7B48v1.3.zip) or its entry ("download_version":"1.3"), for the newest first. */
function versionOf(f: MsiFile): number {
  const v = /v(\d+)\.(\d+)/i.exec(f.path) ?? /(?:^|\s)(\d{1,2})\.(\d{1,2})(?:\s|$)/.exec(f.about);
  return v ? Number(v[1]) * 100 + Number(v[2]) : 0;
}

/** The files in MSI's list most likely the English board manual, best first, newest version first among equals. */
export function rankMsiFiles(files: readonly MsiFile[]): MsiFile[] {
  return files.map((f, i) => ({ f, i, score: msiFileScore(f), v: versionOf(f) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || b.v - a.v || a.i - b.i)
    .map((r) => r.f);
}

/** Whether an address is a file in MSI's manual folder on the download host Rig asks. */
export const isMsiFileAddress = (address: string) => {
  const path = msiFilePath(address);
  return path !== null && address === `https://${MSI_FILES}${MSI_FOLDER}${path}`;
};
