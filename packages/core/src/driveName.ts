// What a drive is called on screen: its maker and product name, read from the model string the drive gives Windows.
import type { Disk } from "./telemetry";
import { isOptaneModule, isOptanePair, optaneModuleName, optanePairName } from "./optane";

const kindName: Record<Disk["media"], string> = { nvme: "NVMe SSD", ssd: "SATA SSD", hdd: "Hard drive", unknown: "Drive" };

/**
 * The maker of an NVMe drive by its controller's PCI vendor id (Disk.pciVendor), for drive makers that use their own id.
 * Controller makers whose ids many brands share (Phison 1987, Silicon Motion 126F, MAXIO 1E4B and the like) are left
 * out, as their id doesn't say whose drive it is, and so is Intel's 8086, which its RAID and VMD controllers carry too.
 */
const nvmeMakers: Record<string, string> = {
  "144d": "Samsung",
  "1bb1": "Seagate",
  "15b7": "SanDisk",
  "1c5c": "SK hynix",
  "1344": "Micron",
  "2646": "Kingston",
  "1e0f": "KIOXIA",
  "1179": "Toshiba",
  "1cc1": "ADATA",
};

/** A model string read into its parts. product is missing when only the maker is known; sizeGb when the string doesn't say. */
export interface DriveModel { maker: string; product?: string; sizeGb?: number }

/** "500 GB", "1 TB", "1.9 TB": a size as drives are sold, from Windows' size in GB (10^9 bytes) or a model code. */
export function driveSize(gb: number): string {
  if (gb >= 1000) { const tb = gb / 1000; return `${+(tb >= 10 ? tb.toFixed(0) : tb.toFixed(1))} TB`; }
  return `${Math.round(gb)} GB`;
}

/** "1T0" or "1T00" as 1000 GB, "512" as 512 GB: the size codes makers put in a model. */
const codeGb = (s: string) => { const t = /^(\d)T(\d*)$/i.exec(s); return t ? Number(`${t[1]}.${t[2] || 0}`) * 1000 : Number(s); };
/** A size a person wrote into the model, such as "2TB", "500GB" or "1 TB". */
const SIZE = /\b(\d+(?:\.\d+)?)\s?(TB|GB|T|G)\b/i;
const sizeIn = (s: string) => { const m = SIZE.exec(s); return m ? Number(m[1]) * (/^t/i.test(m[2]) ? 1000 : 1) : undefined; };

/** Makers as they write their own names, keyed by how model strings spell them. */
const MAKER: Record<string, string> = {
  samsung: "Samsung", crucial: "Crucial", micron: "Micron", seagate: "Seagate", kingston: "Kingston", intel: "Intel", solidigm: "Solidigm",
  toshiba: "Toshiba", kioxia: "KIOXIA", sandisk: "SanDisk", adata: "ADATA", xpg: "XPG", corsair: "Corsair", sabrent: "Sabrent",
  lexar: "Lexar", pny: "PNY", teamgroup: "TeamGroup", team: "TeamGroup", patriot: "Patriot", hp: "HP", hgst: "HGST", hitachi: "Hitachi",
  gigabyte: "Gigabyte", msi: "MSI", transcend: "Transcend", netac: "Netac", inland: "Inland", apacer: "Apacer",
  skhynix: "SK hynix", "sk hynix": "SK hynix", hynix: "SK hynix", wd: "WD", wdc: "WD", "western digital": "WD", verbatim: "Verbatim",
  "silicon power": "Silicon Power", lenovo: "Lenovo", acer: "Acer", hikvision: "Hikvision", fanxiang: "Fanxiang", kingspec: "KingSpec",
};
const BRAND = new RegExp(`^(${Object.keys(MAKER).sort((a, b) => b.length - a.length).map((k) => k.replace(" ", "[ _]?")).join("|")})(?=[\\s_-])`, "i");

/** Words a product name doesn't need: the kind of drive and its size, which the name says once at its end. */
const tidy = (s: string) => s.replace(/_/g, " ").replace(SIZE, "").replace(/\b(SSD|NVMe|M\.2|Solid State Drive|Hard Drive|Disk)\b/gi, "").replace(/\s+/g, " ").trim();

type Rule = (m: string) => DriveModel | undefined;

// Each maker's own codes, for drives that give Windows a part number rather than a name. The size in a code wins over
// the disk's own size, as it's the size the drive was sold as.
const rules: Rule[] = [
  // Crucial: CT500MX500SSD1 (MX500 500 GB), CT1000P3PSSD8 (P3 Plus 1 TB), CT2000T700SSD3.
  (m) => {
    const c = /^(?:Crucial[_ ]+)?CT(\d{3,4})([A-Z]{1,2}\d{1,3})(P?)SSD\d*/i.exec(m);
    return c ? { maker: "Crucial", product: `${c[2].toUpperCase()}${c[3] ? " Plus" : ""}`, sizeGb: Number(c[1]) } : undefined;
  },
  // Micron: "Micron 2400 MTFDKBA1T0QFM", "Micron_2300_MTFDHBA512TDV".
  (m) => {
    const c = /^Micron[_ ]+(\d{4}[A-Z]*|[A-Z]\d{3,4}[A-Z]*)?[_ ]*(?:NVMe[_ ]*)?(?:MTFD[A-Z]{3}(\dT\d|\d{3,4}))?/i.exec(m);
    return c ? { maker: "Micron", product: c[1]?.toUpperCase(), sizeGb: c[2] ? codeGb(c[2]) : sizeIn(m) } : undefined;
  },
  // Samsung's shop codes: MZ-V8P1T0 (980 PRO 1 TB), MZ-77E500.
  (m) => {
    const c = /^(?:Samsung[_ ]+)?MZ-(V9P|V8P|V8V|V7S|V7E|77E|77Q|76E|76Q)(\dT\d|\d{3})/i.exec(m);
    const names: Record<string, string> = { V9P: "990 PRO", V8P: "980 PRO", V8V: "980", V7S: "970 EVO Plus", V7E: "970 EVO", "77E": "870 EVO", "77Q": "870 QVO", "76E": "860 EVO", "76Q": "860 QVO" };
    return c ? { maker: "Samsung", product: names[c[1].toUpperCase()], sizeGb: codeGb(c[2]) } : undefined;
  },
  // Samsung's codes for drives that come inside PCs: MZVLB512HBJQ (PM981), MZVL2512HCJQ (PM9A1).
  (m) => {
    const c = /^(?:Samsung[_ ]+)?(MZ[0-9A-Z]{3})(\dT\d|\d{3})[A-Z]/i.exec(m);
    const names: Record<string, string> = { MZVLB: "PM981", MZVL2: "PM9A1", MZVLQ: "PM991", MZVLW: "PM961", MZVKW: "SM961", MZ7LN: "PM871" };
    return c ? { maker: "Samsung", product: names[c[1].toUpperCase()], sizeGb: codeGb(c[2]) } : undefined;
  },
  // Samsung by name: "Samsung SSD 980 PRO 1TB", "Samsung SSD 870 EVO 500GB".
  (m) => (/^Samsung[_ ]/i.test(m) ? { maker: "Samsung", product: tidy(m.replace(/^Samsung[_ ]+/i, "")) || undefined, sizeGb: sizeIn(m) } : undefined),
  // WD by name: "WD_BLACK SN850X 2000GB", "WD Blue SN570 1TB", "WDC PC SN530 SDBPNPZ-512G-1014".
  (m) => {
    const c = /^(?:WDC[_ ]+)?WD[_ ](BLACK|Blue|Green|Red|Purple)\b(.*)$/i.exec(m) ?? /^(?:WDC[_ ]+|WD[_ ]+)(PC[_ ]SN\d+\w*|SN\d+\w*)(.*)$/i.exec(m);
    if (!c) return undefined;
    const color = /^(black|blue|green|red|purple)$/i.test(c[1]) ? `${c[1][0].toUpperCase()}${c[1].slice(1).toLowerCase()}` : c[1].replace(/_/g, " ").toUpperCase();
    const model = color.includes("SN") ? undefined : /\b(SN\d+\w*)\b/i.exec(c[2])?.[1].toUpperCase();
    const code = /-(\dT\d{1,2}|\d{3,4})G?-/i.exec(c[2]);
    return { maker: "WD", product: [color, model].filter(Boolean).join(" "), sizeGb: code ? codeGb(code[1]) : sizeIn(c[2]) };
  },
  // WD SSD codes: WDS100T2B0A (WD Blue 1 TB), WDS500G3X0C (WD Black 500 GB).
  (m) => {
    const c = /^(?:WDC[_ ]+)?WDS(\d{3})([GT])\d([BGXR])/i.exec(m);
    if (!c) return undefined;
    const color: Record<string, string> = { B: "Blue", G: "Green", X: "Black", R: "Red" };
    const n = Number(c[1]);
    return { maker: "WD", product: color[c[3].toUpperCase()], sizeGb: c[2].toUpperCase() === "T" ? n * 10 : n };
  },
  // WD hard drives: WD10EZEX (Blue 1 TB), WD40EFRX (Red 4 TB), WD5000AAKX (500 GB).
  (m) => {
    const c = /^(?:WDC[_ ]+)?WD(\d{2,4})([A-Z]{4})/i.exec(m);
    if (!c) return undefined;
    const f = c[2].toUpperCase();
    const family = /^E[AZ]RX/.test(f) ? "Green" : f.startsWith("EZ") ? "Blue" : f.startsWith("FF") ? "Red Pro" : f.startsWith("EF") ? "Red" : f.startsWith("FZ") ? "Black" : f.startsWith("PU") ? "Purple" : undefined;
    const n = Number(c[1]);
    return { maker: "WD", product: family, sizeGb: c[1].length === 4 ? n / 10 : n * 100 };
  },
  // Seagate by name: "Seagate FireCuda 530 ZP1000GM30013".
  (m) => {
    const c = /^Seagate[_ ]+(.*?)(?:\s+Z[A-Z](\d{3,4})[A-Z0-9]*)?$/i.exec(m);
    return c ? { maker: "Seagate", product: tidy(c[1]) || undefined, sizeGb: c[2] ? Number(c[2]) : sizeIn(c[1]) } : undefined;
  },
  // Seagate codes: ST4000DM004 (BarraCuda 4 TB), ST2000LX001 (FireCuda 2 TB), ST8000VN004 (IronWolf 8 TB).
  (m) => {
    const c = /^ST(\d{3,5})([A-Z]{2})\d{3,4}/i.exec(m);
    if (!c) return undefined;
    const family: Record<string, string> = { DM: "BarraCuda", LM: "BarraCuda", LX: "FireCuda", DX: "FireCuda", VN: "IronWolf", NE: "IronWolf Pro", NT: "IronWolf Pro", VX: "SkyHawk" };
    return { maker: "Seagate", product: family[c[2].toUpperCase()] ?? m.split("-")[0].toUpperCase(), sizeGb: Number(c[1]) };
  },
  // Kingston codes: SA400S37480G (A400 480 GB), SNV2S1000G (NV2 1 TB), SKC3000D2048G (KC3000 2 TB).
  (m) => {
    const code = m.replace(/^Kingston[_ ]+/i, "").toUpperCase();
    const families: [RegExp, string][] = [
      [/^SA400S37(\d+)G/, "A400"], [/^SA2000M8(\d+)G/, "A2000"], [/^SKC2500M8(\d+)G/, "KC2500"], [/^SKC2000M8(\d+)G/, "KC2000"],
      [/^SKC3000[SD](\d+)G/, "KC3000"], [/^SKC600(?:MS)?(\d+)G/, "KC600"], [/^SNVS(\d+)G/, "NV1"], [/^SNV2S(\d+)G/, "NV2"], [/^SNV3S(\d+)G/, "NV3"],
      [/^SFYR[SD]?(\d+)G/, "FURY Renegade"], [/^SUV400S37(\d+)G/, "UV400"], [/^SUV500(?:MS)?(\d+)G/, "UV500"],
    ];
    for (const [re, product] of families) { const c = re.exec(code); if (c) return { maker: "Kingston", product, sizeGb: Number(c[1]) }; }
    return undefined;
  },
  // SK hynix: "SK hynix PC801 HFS512GEJ9X101N", "SKHynix_HFS512GDE9X081N", and its shop codes SHGP31-1000GM (Gold P31).
  (m) => {
    const shop = /^(?:SK[_ ]?hynix[_ ]+)?SH(GP31|PP41)-(\d{3,4})G/i.exec(m);
    if (shop) return { maker: "SK hynix", product: shop[1].toUpperCase() === "GP31" ? "Gold P31" : "Platinum P41", sizeGb: Number(shop[2]) };
    const c = /^SK[_ ]?hynix[_ ]+(?:([A-Z]{1,2}\d{2,3}[A-Z]?)[_ ]+)?(?:HF[SM](\d{3})([GT]))?/i.exec(m);
    if (!c) return undefined;
    const rest = m.slice(c[0].length);
    return { maker: "SK hynix", product: c[1]?.toUpperCase() ?? (c[2] ? undefined : tidy(rest) || undefined), sizeGb: c[2] ? Number(c[2]) * (c[3].toUpperCase() === "T" ? 1000 : 1) : sizeIn(m) };
  },
  // Intel and Solidigm: SSDPEKNW010T8 (660p 1 TB), SSDPEKKW256G8 (760p), SSDPFKNU010TZ (Solidigm P41 Plus).
  (m) => {
    const c = /^(INTEL|SOLIDIGM)?[_ ]*SSD(P[EF]|SC)([A-Z0-9]{2,4}?)(\d{3})([GT])/i.exec(m);
    if (!c) return undefined;
    const fam = (c[2] + c[3]).toUpperCase();
    const names: Record<string, string> = { PEKNW: "660p", PEKKW: "760p", PEKNU: "670p", SC2KW: "545s", PFKNU: "P41 Plus", PFKKW: "P44 Pro" };
    const maker = c[1]?.toUpperCase() === "SOLIDIGM" || fam.startsWith("PF") ? "Solidigm" : "Intel";
    return { maker, product: names[fam], sizeGb: Number(c[4]) * (c[5].toUpperCase() === "T" ? 100 : 1) };
  },
  // KIOXIA (once Toshiba's memory business): "KIOXIA-EXCERIA PLUS G2 SSD", "KXG60ZNV512G KIOXIA", "KBG40ZNS256G NVMe KIOXIA 256GB".
  (m) => {
    if (!/kioxia|^(?:TOSHIBA[_ ]+)?K[BX]G\d/i.test(m)) return undefined;
    const exceria = /EXCERIA(?:[ _-]+(PLUS|PRO))?(?:[ _-]+(G\d))?/i.exec(m);
    const code = /\bK([BX]G)(\d)\d?ZN[SV](\dT\d{1,2}|\d{3})/i.exec(m);
    const product = exceria ? ["EXCERIA", exceria[1]?.toUpperCase(), exceria[2]?.toUpperCase()].filter(Boolean).join(" ") : code ? `${code[1].toUpperCase()}${code[2]}` : undefined;
    return { maker: /toshiba/i.test(m) ? "Toshiba" : "KIOXIA", product, sizeGb: code ? codeGb(code[3]) : sizeIn(m.replace(/\bG\d\b/i, "")) };
  },
  // Toshiba hard drives: DT01ACA100 (1 TB), MQ04ABF100 (1 TB).
  (m) => {
    const c = /^TOSHIBA[_ ]+((?:DT|MQ|MD)\w*?)(\d{3})$/i.exec(m);
    return c ? { maker: "Toshiba", sizeGb: Number(c[2]) * 10 } : undefined;
  },
  // SanDisk: SDSSDA240G (SSD Plus 240 GB), SDSSDH3 1T00 (Ultra 3D 1 TB).
  (m) => {
    const c = /^(?:SanDisk[_ ]+)?SDSSD(A|H3|HII|XPS|HP)[_ ]*(\dT\d{1,2}|\d{3,4})G?/i.exec(m);
    const names: Record<string, string> = { A: "SSD Plus", H3: "Ultra 3D", HII: "Ultra II", XPS: "Extreme PRO", HP: "Ultra Plus" };
    return c ? { maker: "SanDisk", product: names[c[1].toUpperCase()], sizeGb: codeGb(c[2]) } : undefined;
  },
  // ADATA's XPG drives: SX8200PNP (XPG SX8200 Pro), SX6000LNP (XPG SX6000 Lite).
  (m) => {
    const c = /^(?:ADATA[_ ]+)?(SX\d{4})([PL])NP/i.exec(m);
    return c ? { maker: "ADATA", product: `XPG ${c[1].toUpperCase()} ${c[2].toUpperCase() === "P" ? "Pro" : "Lite"}`, sizeGb: sizeIn(m) } : undefined;
  },
  // Corsair's Force drives give no maker: "Force MP510".
  (m) => (/^Force[_ ]+(MP\d+|LE|LX|GT)\b/i.test(m) ? { maker: "Corsair", product: tidy(m), sizeGb: sizeIn(m) } : undefined),
  // Any other maker that writes its own name first: "Sabrent Rocket 4.0 1TB", "Lexar SSD NM790 1TB", "HP SSD EX950 1TB".
  (m) => {
    const c = BRAND.exec(m);
    if (!c) return undefined;
    const maker = MAKER[c[1].toLowerCase().replace("_", " ")] ?? MAKER[c[1].toLowerCase().replace(/[ _]/, "")];
    return maker ? { maker, product: tidy(m.slice(c[0].length)) || undefined, sizeGb: sizeIn(m) } : undefined;
  },
];

/**
 * A model string read into maker, product and size by the makers' own naming, or undefined when no maker is known
 * from it. Bus words Windows puts around a model ("NVMe ", " USB Device") are left out first.
 */
export function decodeDriveModel(model: string): DriveModel | undefined {
  const m = model.trim().replace(/\s+/g, " ").replace(/^(NVMe|ATA|SCSI)\s+/i, "").replace(/\s+(USB|SCSI|ATA)\s+Device$/i, "");
  if (!m) return undefined;
  for (const rule of rules) {
    const d = rule(m);
    if (d) return { maker: d.maker, ...(d.product ? { product: d.product } : {}), ...(d.sizeGb ? { sizeGb: d.sizeGb } : {}) };
  }
  return undefined;
}

/**
 * A drive's name as people read it: maker, product and size, as "Crucial MX500 500 GB" for the code CT500MX500SSD1.
 * The size comes from the model when it says one, else from the disk's own size; `size: false` leaves it out, for a
 * line that says the size itself. A maker known without its product is named with the kind of drive ("Toshiba hard
 * drive 1 TB"). Some drives tell Windows a serial-like string in place of their model (a long run of hex digits, such
 * as "0X3311...25000"); those are named by their kind, "NVMe SSD", never by the string, with the maker in front when
 * the drive's controller names it ("Seagate NVMe SSD"). A model no rule reads stays as Windows gave it.
 */
/** A drive's key in finding and alert ids: its model, with its disk number when another drive is the same model, so each keeps its own. */
export function diskKey(disks: readonly Pick<Disk, "model" | "number">[], d: Pick<Disk, "model" | "number">): string {
  return d.number != null && disks.filter((x) => x.model === d.model).length > 1 ? `${d.model}#${d.number}` : d.model;
}

export function driveName(d: Pick<Disk, "model" | "media" | "pciVendor"> & { sizeGb?: number }, o: { size?: boolean } = {}): string {
  const m = d.model.trim();
  // An Optane module, or the pair it makes with a drive, by the name on its box, with the size that says.
  if (isOptaneModule(m)) return o.size === false ? optaneModuleName(m).replace(/ \d+ GB$/, "") : optaneModuleName(m);
  if (isOptanePair(m)) return optanePairName(m);
  const sized = (name: string, gb?: number) => (o.size !== false && gb && gb > 0 ? `${name} ${driveSize(gb)}` : name);
  const digits = (m.match(/\d/g) ?? []).length;
  const raw = !m || /^0x/i.test(m) || (!/\s/.test(m) && m.length >= 20 && digits >= m.length / 3);
  if (raw) {
    const maker = d.media === "nvme" && d.pciVendor ? nvmeMakers[d.pciVendor.toLowerCase()] : undefined;
    return sized(maker ? `${maker} ${kindName[d.media]}` : kindName[d.media], d.sizeGb);
  }
  const read = decodeDriveModel(m);
  if (!read) return m;
  const kind = d.media === "unknown" ? "drive" : d.media === "hdd" ? "hard drive" : kindName[d.media];
  return sized(`${read.maker} ${read.product ?? kind}`, read.sizeGb ?? d.sizeGb);
}
