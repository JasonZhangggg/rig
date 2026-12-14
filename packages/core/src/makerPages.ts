// Addresses on a maker's own site that Rig builds itself, rather than ones the AI found: where MSI keeps a board's manual
// by its board code, and each maker's support page for a model, which opens in the person's own browser when a lookup
// finds nothing. Pure, so the server, the screens and the tests agree.

import { makerId } from "./makers";
import type { ManualKind } from "./manuals";

// ----- MSI's manuals by board code -----

/** The hosts MSI serves manual PDFs from. Its main site turns automatic readers away, these don't. */
export const MSI_MANUAL_HOSTS = ["download.msi.com", "download-2.msi.com"] as const;
const MSI_MANUAL_PATH = "/archive/mnu_exe/mb/";

/** Manual versions Rig tries, oldest first: most boards have a 1.x manual, and the first one found ends the search. */
const MSI_VERSIONS: string[] = [];
for (let major = 1; major <= 3; major++) for (let minor = 0; minor <= 5; minor++) MSI_VERSIONS.push(`${major}.${minor}`);

/**
 * Where an MSI board's manual may be, from its board code: MSI names the PDF after the code, "MS-7B48" ->
 * E7B48v1.0.pdf, E7B48v1.1.pdf… on each of its download hosts. Nothing for another maker or a model with no code.
 */
export function msiManualAddresses(t: { maker: string; kind: ManualKind; code?: string }): string[] {
  if (makerId(t.maker) !== "msi" || t.kind !== "motherboard" || !t.code) return [];
  const m = /^MS-([0-9A-Z]{4,5})$/i.exec(t.code.trim());
  if (!m) return [];
  const id = m[1].toUpperCase();
  return MSI_VERSIONS.flatMap((v) => MSI_MANUAL_HOSTS.map((h) => `https://${h}${MSI_MANUAL_PATH}E${id}v${v}.pdf`));
}

/** Whether an address is one msiManualAddresses could give: https, on one of MSI's download hosts, in its manual folder. */
export function isMsiManualAddress(address: string): boolean {
  let u: URL;
  try { u = new URL(address); } catch { return false; }
  return u.protocol === "https:" && !u.port && !u.username && (MSI_MANUAL_HOSTS as readonly string[]).includes(u.hostname.toLowerCase())
    && u.pathname.startsWith(MSI_MANUAL_PATH) && /\.pdf$/i.test(u.pathname);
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
