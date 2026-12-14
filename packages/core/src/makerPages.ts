// Addresses on a maker's own site that Rig builds itself, rather than ones the AI found: where MSI, Gigabyte and ASRock
// may keep a board's manual on their download hosts, and each maker's support page for a model, which opens in the
// person's own browser when a lookup finds nothing. Pure, so the server, the screens and the tests agree.

import { makerId } from "./makers";
import type { ManualKind } from "./manuals";

// ----- Manuals on each maker's download hosts -----

/**
 * The download hosts some makers serve manual PDFs from, and the folder they're in. Their main sites turn automatic
 * readers away (MSI's and Gigabyte's answer 403, ASRock's sends a bot check), these hosts don't. ASUS names its PDFs
 * after a document number that can't be worked out from the model, so it's left to the AI.
 */
const downloadSites: Record<string, { hosts: readonly string[]; path: string; max: number }> = {
  msi: { hosts: ["download.msi.com", "download-2.msi.com"], path: "/archive/mnu_exe/mb/", max: 48 },
  gigabyte: { hosts: ["download.gigabyte.com"], path: "/FileList/Manual/", max: 32 },
  asrock: { hosts: ["download.asrock.com"], path: "/Manual/", max: 6 },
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
 * PROB650M-P.pdf, "MAG Z790 TOMAHAWK WIFI" -> MAGZ790TOMAHAWKWIFI.pdf), sometimes with _English or _EN after it; older
 * boards after the board code ("MS-7B86" -> E7B86v2.1.pdf). Names first, since they need no code, then the code's versions.
 */
function msiNames(model: string, code?: string): string[] {
  const m = bareModel(/^msi\s+/i, model).toUpperCase();
  const names: string[] = [];
  if (m && !/^MS-[0-9A-Z]{4,5}$/.test(m)) {
    const keepDash = m.replace(/\s+/g, "").replace(/[^A-Z0-9-]/g, "");
    for (const n of unique([keepDash, keepDash.replace(/-/g, "")])) names.push(`${n}.pdf`, `${n}_English.pdf`, `${n}_EN.pdf`);
  }
  const c = code && /^MS-([0-9A-Z]{4,5})$/i.exec(code.trim());
  if (c) for (const v of MSI_VERSIONS) names.push(`E${c[1].toUpperCase()}v${v}.pdf`);
  return names;
}

/**
 * Gigabyte names a manual mb_manual_{model}_{revision}{version}_e.pdf, the model in lower case with dashes for spaces
 * and no "(rev. 1.1)" ("B850I AORUS PRO" -> mb_manual_b850i-aorus-pro_1103_e.pdf); older ones mb_manual_{model}_e_v1.pdf.
 * The board's own revision, when the model gives it, goes first, then revisions 1.0 to 1.3.
 */
function gigabyteNames(model: string): string[] {
  const plain = bareModel(/^gigabyte\s+/i, model);
  const rev = /\(\s*rev\.?\s*(\d)\.(\d)\s*\)/i.exec(plain);
  const slug = plain.replace(/\(\s*rev[^)]*\)/gi, " ").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (!slug) return [];
  const revs = unique([rev ? `${rev[1]}${rev[2]}` : "", "10", "11", "12", "13"]).slice(0, 4);
  const names: string[] = [];
  revs.forEach((r, i) => {
    names.push(...["01", "02", "03", "1", "04", "05", "06"].map((v) => `mb_manual_${slug}_${r}${v}_e.pdf`));
    if (i === 0) names.push(`mb_manual_${slug}_e.pdf`, `mb_manual_${slug}_e_v1.pdf`, `mb_manual_${slug}_e_v2.pdf`);
  });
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
 * Where a board's manual may be on its maker's download hosts, most likely first: every file name the maker uses for
 * a model like it, on each of its hosts. Only MSI, Gigabyte and ASRock, each bounded; nothing for another maker.
 */
export function manualAddresses(maker: string, model: string, code?: string): string[] {
  const site = siteOf(maker);
  if (!site) return [];
  const urls = namers[site.id](model, code).flatMap((n) => site.hosts.map((h) => `https://${h}${site.path}${encodeURIComponent(n)}`));
  return unique(urls).filter((u) => isDownloadAddress(maker, u)).slice(0, site.max);
}

/** Whether an address is on one of this maker's download hosts, in its manual folder, as manualAddresses gives them. */
export function isDownloadAddress(maker: string, address: string): boolean {
  const site = siteOf(maker);
  let u: URL;
  try { u = new URL(address); } catch { return false; }
  if (!site || u.protocol !== "https:" || u.port || u.username || u.password || u.search || u.hash) return false;
  const rest = u.pathname.slice(site.path.length);
  return site.hosts.includes(u.hostname.toLowerCase()) && u.pathname.startsWith(site.path) && /\.pdf$/i.test(rest)
    && !/\/|\\|%2f|%5c/i.test(rest);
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
