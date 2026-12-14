// Addresses on a maker's own site that Rig builds itself, rather than ones the AI found: where MSI, Gigabyte and ASRock
// may keep a board's manual on their download hosts, and each maker's support page for a model, which opens in the
// person's own browser when a lookup finds nothing. Pure, so the server, the screens and the tests agree.

import { makerId } from "./makers";
import type { ManualKind } from "./manuals";

// ----- Manuals on each maker's download hosts -----

/**
 * The download host some makers serve manual PDFs from, and the folder they're in. Their main sites turn automatic
 * readers away (MSI's and Gigabyte's answer 403, ASRock's sends a bot check), these hosts don't. ASUS names its PDFs
 * after a document number that can't be worked out from the model, so the server reads ASUS's own list of a model's
 * manuals instead (probeAsusManual in apps/server/src/manuals.ts).
 */
const downloadSites: Record<string, { host: string; path: string; max: number }> = {
  msi: { host: "download-2.msi.com", path: "/archive/mnu_exe/mb/", max: 48 },
  gigabyte: { host: "download1.gigabyte.com", path: "/Files/Manual/", max: 64 },
  asrock: { host: "download.asrock.com", path: "/Manual/", max: 6 },
};

/**
 * Other addresses for the same files: download.msi.com redirects every request to the same path on download-2.msi.com,
 * and download.gigabyte.com answers every name, real or not, with a redirect to download1.gigabyte.com/Files/Manual/.
 * Rig asks the host behind them directly, and moves an address the AI found on one of these to it.
 */
const otherHosts: Record<string, readonly { host: string; path: string }[]> = {
  msi: [{ host: "download.msi.com", path: "/archive/mnu_exe/mb/" }],
  gigabyte: [{ host: "download.gigabyte.com", path: "/FileList/Manual/" }, { host: "download.gigabyte.com", path: "/Files/Manual/" }],
};

const siteOf = (maker: string) => { const id = makerId(maker); return Object.hasOwn(downloadSites, id) ? { id, ...downloadSites[id] } : null; };

/** Whether Rig can look for a maker's manuals on its download hosts by their file names. */
export const hasDownloadSite = (maker: string) => siteOf(maker) !== null;

const unique = (list: string[]) => [...new Set(list.filter(Boolean))];

/** A model as people and Windows write it, without the maker's name in front or a board code after it. */
const bareModel = (maker: RegExp, model: string) => model.replace(/\s+/g, " ").trim().replace(maker, "").replace(/\s*\(\s*MS-[0-9A-Z]{4,5}\s*\)\s*$/i, "").trim();

/** Manual versions Rig tries by an MSI board's code, oldest first: most boards have a 1.x manual. */
const MSI_VERSIONS: string[] = [];
for (let major = 1; major <= 3; major++) for (let minor = 0; minor <= 5; minor++) MSI_VERSIONS.push(`${major}.${minor}`);

/**
 * MSI names a board's manual after its marketing name, upper case with the spaces taken out ("PRO B650M-P" ->
 * PROB650M-P.pdf, "MAG Z790 TOMAHAWK WIFI" -> MAGZ790TOMAHAWKWIFI.pdf), sometimes with _English or _EN after it
 * (MAGX870TOMAHAWKWIFI_English.pdf); older boards after the board code ("MS-7B86" -> E7B86v2.1.pdf). The name with its
 * dashes kept, then without them, then each with _English and _EN, since they need no code; then the code's versions.
 */
function msiNames(model: string, code?: string): string[] {
  const m = bareModel(/^msi\s+/i, model).toUpperCase();
  const names: string[] = [];
  if (m && !/^MS-[0-9A-Z]{4,5}$/.test(m)) {
    const keepDash = m.replace(/\s+/g, "").replace(/[^A-Z0-9-]/g, "");
    const forms = unique([keepDash, keepDash.replace(/-/g, "")]);
    for (const end of ["", "_English", "_EN"]) for (const n of forms) names.push(`${n}${end}.pdf`);
  }
  const c = code && /^MS-([0-9A-Z]{4,5})$/i.exec(code.trim());
  if (c) for (const v of MSI_VERSIONS) names.push(`E${c[1].toUpperCase()}v${v}.pdf`);
  return names;
}

/**
 * Gigabyte names a manual mb_manual_{model}_{revision}{version}_e.pdf, the model in lower case with dashes for spaces
 * and no "(rev. 1.1)" ("B850I AORUS PRO" -> mb_manual_b850i-aorus-pro_1103_e.pdf); older ones mb_manual_{model}_e_v1.pdf.
 * The board's own revision, when the model gives it, goes first, then revisions 1.0 to 1.3. Some boards share one
 * manual filed under a series name, the model with its last word or two taken off ("B760M DS3H AX" ->
 * mb_manual_b760m-ds3h-series_..., "B550 AORUS ELITE V2" -> mb_manual_b550-aorus-elite-series_...): those come after
 * every name of the board's own, with fewer revisions each.
 */
function gigabyteNames(model: string): string[] {
  const plain = bareModel(/^gigabyte\s+/i, model);
  const rev = /\(\s*rev\.?\s*(\d)\.(\d)\s*\)/i.exec(plain);
  const slug = plain.replace(/\(\s*rev[^)]*\)/gi, " ").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (!slug) return [];
  const own = rev ? `${rev[1]}${rev[2]}` : "";
  const revs = unique([own, "10", "11", "12", "13"]).slice(0, 4);
  const names: string[] = [];
  revs.forEach((r, i) => {
    names.push(...["01", "02", "03", "1", "04", "05", "06"].map((v) => `mb_manual_${slug}_${r}${v}_e.pdf`));
    if (i === 0) names.push(`mb_manual_${slug}_e.pdf`, `mb_manual_${slug}_e_v1.pdf`, `mb_manual_${slug}_e_v2.pdf`);
  });
  const words = slug.split("-");
  const series = unique([1, 2, 0].map((drop) => words.length - drop >= 2 && words.at(-1) !== "series"
    ? `${words.slice(0, words.length - drop).join("-")}-series` : ""));
  for (const s of series) {
    for (const r of unique([own || "10", "11"])) names.push(...["01", "02", "03", "04", "05"].map((v) => `mb_manual_${s}_${r}${v}_e.pdf`));
    names.push(`mb_manual_${s}_e.pdf`);
  }
  return names;
}

/**
 * ASRock names a manual after the model as it writes it, spaces kept or as dashes ("B550M Pro RS.pdf",
 * "B760M-X Gen5.pdf"), with any slash dropped ("Fatal1ty AB350 Gaming-ITX/ac" -> "Fatal1ty AB350 Gaming-ITXac.pdf").
 */
function asrockNames(model: string): string[] {
  const m = bareModel(/^asrock\s+/i, model).replace(/\//g, "");
  if (!m) return [];
  const wifi = (s: string) => s.replace(/\bwi-?fi\b/gi, "WiFi");
  return unique([m, m.replace(/ /g, "-"), m.replace(/-/g, " "), wifi(m), wifi(m).replace(/ /g, "-")]).map((n) => `${n}.pdf`);
}

const namers: Record<string, (model: string, code?: string) => string[]> = { msi: msiNames, gigabyte: gigabyteNames, asrock: asrockNames };

/**
 * Where a board's manual may be on its maker's download host, most likely first: every file name the maker uses for
 * a model like it. Only MSI, Gigabyte and ASRock, each bounded; nothing for another maker.
 */
export function manualAddresses(maker: string, model: string, code?: string): string[] {
  const site = siteOf(maker);
  if (!site) return [];
  const urls = namers[site.id](model, code).map((n) => `https://${site.host}${site.path}${encodeURIComponent(n)}`);
  return unique(urls).filter((u) => isDownloadAddress(maker, u)).slice(0, site.max);
}

/** The file name after a folder, when the address is plain https in that folder on that host, else null. */
function fileIn(address: string, host: string, path: string): string | null {
  let u: URL;
  try { u = new URL(address); } catch { return null; }
  if (u.protocol !== "https:" || u.port || u.username || u.password || u.search || u.hash) return null;
  if (u.hostname.toLowerCase() !== host || !u.pathname.startsWith(path)) return null;
  const rest = u.pathname.slice(path.length);
  return /\.pdf$/i.test(rest) && !/\/|\\|%2f|%5c/i.test(rest) ? rest : null;
}

/** Whether an address is on this maker's download host, in its manual folder, as manualAddresses gives them. */
export function isDownloadAddress(maker: string, address: string): boolean {
  const site = siteOf(maker);
  return !!site && fileIn(address, site.host, site.path) !== null;
}

/**
 * The same file on the host Rig asks, for an address on one of the maker's other download hosts that only redirect
 * there (download.msi.com, download.gigabyte.com). Any other address comes back as it is.
 */
export function mainDownloadAddress(maker: string, address: string): string {
  const site = siteOf(maker);
  if (!site) return address;
  for (const o of otherHosts[site.id] ?? []) {
    const name = fileIn(address, o.host, o.path);
    if (name !== null) return `https://${site.host}${site.path}${name}`;
  }
  return address;
}

// ----- Each maker's support page -----

const q = (model: string) => encodeURIComponent(model);

/** "MAG B650 TOMAHAWK WIFI" -> "MAG-B650-TOMAHAWK-WIFI", the way MSI writes a model in its addresses. */
const msiSlug = (model: string) => model.replace(/^msi\s+/i, "").replace(/[^A-Za-z0-9+]+/g, "-").replace(/^-+|-+$/g, "");

/**
 * Each maker's support page for a model. A maker whose model pages follow a pattern gets the model's own page; the rest
 * get their own support search, with the model typed in where the search takes it from the address, since a guessed
 * product page breaks when the maker renames its site.
 */
const supportPages: Record<string, (model: string, kind: ManualKind) => string> = {
  msi: (model, kind) => kind === "motherboard" && !/^MS-[0-9A-Z]{4,5}$/i.test(model) && msiSlug(model)
    ? `https://www.msi.com/Motherboard/${msiSlug(model)}/support#manual`
    : "https://www.msi.com/support",
  asus: (model) => `https://www.asus.com/searchresult?searchType=support&searchKey=${q(model)}`,
  gigabyte: (model) => `https://www.gigabyte.com/Search?kw=${q(model)}`,
  asrock: () => "https://www.asrock.com/support/index.asp",
  dell: (model) => `https://www.dell.com/support/search/en-us#q=${q(model)}`,
  hp: (model) => `https://support.hp.com/us-en/search?q=${q(model)}`,
  lenovo: (model) => `https://pcsupport.lenovo.com/us/en/search?query=${q(model)}`,
  framework: () => "https://knowledgebase.frame.work/",
};

/** The button that opens a model's support page on its maker's site, or null for a maker Rig has no page for. */
export function supportPage(t: { maker: string; model: string; kind: ManualKind }): { label: string; href: string } | null {
  const page = supportPages[makerId(t.maker)];
  const model = t.model.replace(/\s+/g, " ").trim();
  if (!page || !model) return null;
  return { label: `Open ${t.maker.trim()}'s support page`, href: page(model, t.kind) };
}
