// Which sites a part's manual may come from: each maker's names, as people and Windows write them, and the domains its
// manuals live on. A manual's address is trusted only on its maker's own site; Rig's server checks it again before every
// download.

/** Each maker's names, as people and Windows write them, and the domains its manuals live on (subdomains count). */
const makers: { names: string[]; domains: string[] }[] = [
  { names: ["asus", "asustek", "rog", "republicofgamers", "tuf"], domains: ["asus.com"] },
  { names: ["msi", "microstar"], domains: ["msi.com"] },
  { names: ["gigabyte", "aorus"], domains: ["gigabyte.com"] },
  { names: ["asrock"], domains: ["asrock.com"] },
  { names: ["nzxt"], domains: ["nzxt.com"] },
  { names: ["corsair"], domains: ["corsair.com"] },
  { names: ["lianli"], domains: ["lian-li.com"] },
  { names: ["fractal", "fractaldesign"], domains: ["fractal-design.com"] },
  { names: ["bequiet"], domains: ["bequiet.com"] },
  { names: ["coolermaster"], domains: ["coolermaster.com"] },
  { names: ["seasonic", "seasonicelectronics"], domains: ["seasonic.com"] },
  { names: ["evga"], domains: ["evga.com"] },
  { names: ["thermaltake"], domains: ["thermaltake.com"] },
  { names: ["noctua"], domains: ["noctua.at"] },
  { names: ["arctic"], domains: ["arctic.de"] },
  { names: ["deepcool"], domains: ["deepcool.com"] },
  { names: ["phanteks"], domains: ["phanteks.com"] },
  { names: ["dell", "alienware"], domains: ["dell.com"] },
  { names: ["hp", "hewlettpackard", "hpinc", "omen"], domains: ["hp.com"] },
  { names: ["lenovo"], domains: ["lenovo.com"] },
  { names: ["acer", "predator"], domains: ["acer.com"] },
  { names: ["razer"], domains: ["razer.com"] },
  { names: ["samsung"], domains: ["samsung.com"] },
  { names: ["lg"], domains: ["lg.com"] },
  { names: ["benq"], domains: ["benq.com"] },
  { names: ["nvidia"], domains: ["nvidia.com"] },
  { names: ["amd", "advancedmicrodevices"], domains: ["amd.com"] },
  { names: ["intel"], domains: ["intel.com"] },
  { names: ["zotac"], domains: ["zotac.com"] },
  { names: ["sapphire", "sapphiretechnology"], domains: ["sapphiretech.com"] },
  { names: ["xfx"], domains: ["xfxforce.com"] },
  { names: ["powercolor", "tul"], domains: ["powercolor.com"] },
  { names: ["pny"], domains: ["pny.com"] },
  { names: ["kingston", "hyperx"], domains: ["kingston.com"] },
  { names: ["gskill"], domains: ["gskill.com"] },
  { names: ["crucial", "micron"], domains: ["crucial.com"] },
  { names: ["westerndigital", "wd", "wdc"], domains: ["westerndigital.com", "wdc.com"] },
  { names: ["seagate"], domains: ["seagate.com"] },
  { names: ["microsoft", "surface"], domains: ["microsoft.com"] },
  { names: ["framework", "frameworkcomputer"], domains: ["frame.work"] },
];

/** Words in a company's name that say what kind of company it is, not which one. */
const companyWords = /\b(inc|incorporated|co|corp|corporation|company|ltd|limited|llc|gmbh|ag|sa|plc|computer|computers|technology|technologies|tech|international|electronics|group|holdings)\b\.?/g;

/** "ASUSTeK COMPUTER INC." -> "asustek", "be quiet!" -> "bequiet", "Micro-Star International Co., Ltd." -> "microstar". */
export function makerKey(maker: string): string {
  const plain = maker.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(companyWords, " ");
  const key = plain.replace(/[^\p{L}\p{N}]/gu, "");
  return key || maker.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/** One name for every way of writing a maker: "ASUSTeK COMPUTER INC." and "ROG" -> "asus". A maker Rig doesn't know keeps its key. */
export function makerId(maker: string): string {
  const key = makerKey(maker);
  return makers.find((m) => m.names.includes(key))?.names[0] ?? key;
}

/** The domains a known maker's manuals live on, or null for a maker Rig doesn't know. */
export function makerDomains(maker: string): string[] | null {
  const key = makerKey(maker);
  return makers.find((m) => m.names.includes(key))?.domains ?? null;
}

/** Second-level names under a country code, so "foo.com.tw" counts as one site, not "com.tw". */
const countrySecondLevel = new Set(["co", "com", "net", "org", "ac", "gov", "edu", "ne", "or"]);

/** The part of a host name a company registers: "download.foo.com" -> "foo.com", "www.foo.com.tw" -> "foo.com.tw". */
export function registrableDomain(host: string): string {
  const labels = host.split(".");
  const n = labels.length;
  if (n >= 3 && labels[n - 1].length === 2 && countrySecondLevel.has(labels[n - 2])) return labels.slice(-3).join(".");
  return labels.slice(-2).join(".");
}

/** Whether a host name is on the maker's own site. */
export function makerHost(maker: string, host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!/^[a-z0-9.-]+$/.test(h) || !h.includes(".") || /^[\d.]+$/.test(h)) return false;
  const domains = makerDomains(maker);
  if (domains) return domains.some((d) => h === d || h.endsWith(`.${d}`));
  // A maker Rig doesn't know: the site's own name has to contain the maker's.
  const name = makerKey(maker);
  if (name.length < 3) return false;
  const site = registrableDomain(h).split(".")[0].replace(/[^a-z0-9]/g, "");
  return site.includes(name);
}

/** Why an address can't be used for this maker, or null when it can. */
export function addressProblem(maker: string, address: string): string | null {
  let u: URL;
  try { u = new URL(address); } catch { return "That isn't a web address."; }
  if (u.protocol !== "https:") return "The address has to start with https.";
  if (u.username || u.password || u.port) return "The address has a user name, password or port in it.";
  if (u.hostname.toLowerCase() === SAVED_HOST) {
    // The Internet Archive's copy of a file is the maker's own file, as the maker served it then.
    const original = savedOriginal(address);
    if (!original) return "That isn't the Internet Archive's copy of a file.";
    const host = new URL(original).hostname;
    return makerHost(maker, host) ? null : `That's a saved copy of a file on ${host}, which isn't ${maker}'s own site.`;
  }
  if (!makerHost(maker, u.hostname)) {
    const domains = makerDomains(maker);
    return `${u.hostname} isn't ${maker}'s own site${domains ? ` (${domains.join(" or ")})` : ""}.`;
  }
  return null;
}

/** The Internet Archive, which keeps copies of files that have gone from a maker's site. */
export const SAVED_HOST = "web.archive.org";

/**
 * The address a copy on the Internet Archive was saved from, made https, for a copy of the file itself
 * (https://web.archive.org/web/20240101000000id_/https://download.gigabyte.com/...): the id_ form serves the file as
 * the maker did, not inside the Archive's page. Null for any other address.
 */
export function savedOriginal(address: string): string | null {
  let u: URL;
  try { u = new URL(address); } catch { return null; }
  if (u.protocol !== "https:" || u.hostname.toLowerCase() !== SAVED_HOST || u.port || u.username || u.password || u.hash) return null;
  const m = /^\/web\/(\d{4,14})id_\/(https?:\/\/.+)$/i.exec(u.pathname + u.search);
  if (!m) return null;
  let o: URL;
  try { o = new URL(m[2]); } catch { return null; }
  if (o.username || o.password || (o.port && o.port !== "80" && o.port !== "443") || o.hash) return null;
  o.protocol = "https:";
  o.port = "";
  return o.href;
}
