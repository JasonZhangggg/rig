// Which of a PC's parts are worth a manual, and the maker and model to look
// each one up by. Pure, so My PC and the server agree.

import type { ManualKind, ManualTarget } from "./manuals";
import { manualKinds } from "./manuals";
import type { Part, StillPC } from "./model";
import { askAboutDriver, chipDriverLine, usesBasicDriver } from "./graphicsDriver";
import { addedKinds, editKind } from "./partKinds";
import { compareVersions, dateWords, installedAt, sinceWords, versionWords, type DeviceDriver, type DriversRead } from "./drivers";

/** A detected part to find a manual for. */
export interface PartTarget extends ManualTarget {
  /**
   * Windows only knows the chip ("GeForce RTX 4070"), not the exact card
   * ("ASUS DUAL RTX 4070 OC"), and each card maker writes its own manual. The
   * screen asks the person for the card's own model before looking.
   */
  askModel?: boolean;
}

// Company names as Windows reports them, shortened to how people write them.
const makers: [RegExp, string][] = [
  [/^asus(tek)?\b/i, "ASUS"],
  [/^micro-?star|^msi\b/i, "MSI"],
  [/^gigabyte|^giga-byte/i, "Gigabyte"],
  [/^asrock/i, "ASRock"],
  [/^hewlett|^hp\b/i, "HP"],
  [/^dell\b/i, "Dell"],
  [/^lenovo\b/i, "Lenovo"],
  [/^acer\b/i, "Acer"],
  [/^razer\b/i, "Razer"],
  [/^samsung\b/i, "Samsung"],
  [/^microsoft\b/i, "Microsoft"],
  [/^biostar\b/i, "Biostar"],
  [/^evga\b/i, "EVGA"],
  [/^nvidia\b/i, "NVIDIA"],
  [/^(amd|advanced micro devices)\b/i, "AMD"],
  [/^intel\b/i, "Intel"],
];

/** "ASUSTeK COMPUTER INC." reads as "ASUS", "Micro-Star International Co., Ltd." as "MSI". Unknown names lose their company suffix. */
export function makerName(raw: string | undefined): string {
  const s = (raw ?? "").trim();
  for (const [re, name] of makers) if (re.test(s)) return name;
  return s.replace(/,?\s+(co\.?,?\s*ltd\.?|inc\.?|corp(oration)?\.?|ltd\.?|gmbh|llc)$/i, "").trim();
}

// What firmware writes when the maker left a field empty.
const placeholder = /^(to be filled.*|system (product )?name|default string|not applicable|none|n\/a|o\.?e\.?m\.?|base ?board.*|product name|x+|0+|\s*)$/i;
const integratedGpu = /\b(uhd|iris|hd) graphics\b|^(intel\(r\) )?(arc )?graphics$|radeon(\(tm\))?( \d{3}m)? graphics$|^amd radeon graphics$|vega \d+ graphics|microsoft basic/i;

const real = (s: string | undefined): s is string => !!s && !placeholder.test(s.trim());

/** The label for a kind of part, like "Graphics card". */
export const kindLabel = (k: ManualKind) => manualKinds.find((x) => x.kind === k)?.label ?? "Part";

/**
 * The PC's detected parts worth a manual: the motherboard and a separate
 * graphics card (or the laptop itself), plus a case or power supply once Rig
 * knows its model. Generic stand-ins like "Your case" are left out.
 */
export function manualTargets(pc: StillPC): PartTarget[] {
  const parts = pc.parts ?? {};
  const out: PartTarget[] = [];
  const add = (part: string, kind: ManualKind, maker: string | undefined, model: string | undefined, extra: Partial<PartTarget> = {}) => {
    if (!real(model)) return;
    out.push({ part, kind, maker: real(maker) ? makerName(maker) : "", model: model.trim(), source: "detected", ...extra });
  };

  if (pc.kind === "laptop") {
    const c = parts.chassis;
    add("chassis", "laptop", c?.maker, c?.model);
  } else {
    const b = parts.motherboard;
    // MSI's boards tell Windows "Z370-A PRO (MS-7B48)": the manual is looked up by the name on the box, with the code beside it.
    const { model, code } = boardCode(b?.model ?? "");
    add("motherboard", "motherboard", b?.maker, model, code ? { code } : {});
  }
  // A laptop's graphics chip is soldered to its board: the laptop's own manual covers it, and there's no card to name.
  // Once the person named the card themselves, there's nothing to ask.
  const g = parts.gpu;
  if (g && pc.kind !== "laptop" && !integratedGpu.test(g.name) && !pc.graphics?.find((x) => x.name === g.name)?.integrated) add("gpu", "gpu", g.maker, g.model ?? g.name, g.detected ? {} : { askModel: true });
  for (const [key, kind] of [["case", "case"], ["psu", "psu"], ["cooler", "cooler"]] as const) {
    const p = parts[key];
    if (p?.model) add(key, kind, p.maker, p.model);
  }
  // A drive the person named, and the other parts they added.
  for (const [key, p] of Object.entries(parts)) {
    if (key === "ssd" && p.detected) add(key, "storage", p.maker, p.model);
    if (!p.added || key in { case: 1, psu: 1, cooler: 1 }) continue;
    add(key, addedKinds.find((k) => k.kind === editKind(key, pc.edits?.[key]))?.manual ?? "other", p.maker, p.model);
  }
  return out;
}

/**
 * The model on the box and the maker's board code, from what a board tells Windows: "Z370-A PRO (MS-7B48)" is the
 * Z370-A PRO, code MS-7B48. A board that gives only its code ("MS-7B48") keeps it as the model, since that's all Rig has.
 */
export function boardCode(product: string): { model: string; code?: string } {
  const p = product.replace(/\s+/g, " ").trim();
  const m = /^(.*?)\s*\(\s*(MS-[0-9A-Z]{4,5})\s*\)$/i.exec(p);
  if (m && m[1].trim()) return { model: m[1].trim(), code: m[2].toUpperCase() };
  if (/^MS-[0-9A-Z]{4,5}$/i.test(p)) return { model: p.toUpperCase(), code: p.toUpperCase() };
  return { model: p };
}

/** A key for a part only the person named, like "extra:psu-corsair-rm850x". */
export function extraPartKey(kind: ManualKind, maker: string, model: string): string {
  const slug = `${kind} ${maker} ${model}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  return `extra:${slug}`;
}

// ----- Drivers and BIOS -----

/** Each graphics chip maker's own driver page. */
export const chipDriverPages: Record<string, string> = {
  NVIDIA: "https://www.nvidia.com/en-us/drivers/",
  AMD: "https://www.amd.com/en/support/download/drivers.html",
  Intel: "https://www.intel.com/content/www/us/en/support/detect.html",
};

/** Whose graphics driver a part uses, for that maker's page: the driver says it, or the card's name or maker does. */
export const chipMakerOf = (p: Pick<Part, "name" | "maker" | "driver" | "detected">): string | undefined =>
  Object.keys(chipDriverPages).find((k) => p.driver?.installed.startsWith(k) || p.name.includes(k) || (p.detected?.maker ?? p.maker) === k);

/**
 * Makers' support sites, where the drivers, BIOS and manual for a laptop or motherboard are found by typing the model
 * in. Only landing pages, on the domains the server already trusts for each maker's manuals: a page deep inside a
 * maker's site moves too often to keep.
 */
export const laptopSupportPages: Record<string, string> = {
  ASUS: "https://www.asus.com/support/download-center/",
  Lenovo: "https://pcsupport.lenovo.com/",
  Dell: "https://www.dell.com/support/home/",
  HP: "https://support.hp.com/drivers",
  MSI: "https://www.msi.com/support",
  Gigabyte: "https://www.gigabyte.com/Support",
  Razer: "https://mysupport.razer.com/",
};

/** One row of Drivers and BIOS on the Manuals tab. */
export interface DriverRow {
  /** The part's key on My PC; "laptop" for a laptop's support site; "graphics:<chip>" for a chip with no part of its own; "driver:<device>" for one from the drivers read. */
  id: string;
  /** In bold: the part, chip or laptop. */
  name: string;
  /** What the row is about: "BIOS", "Graphics driver", "Graphics card driver", "Drivers, BIOS and manual". */
  what: string;
  /** The version installed, like "Intel 32.0.101.6078" or "UX3405MA.308". */
  installed?: string;
  /** The maker's date for it, or that the maker's driver isn't in, as the part's page says it. */
  note?: string;
  /** Windows runs the chip with its own basic driver: the maker's isn't in. */
  basic?: true;
  /** A newer version Rig knows is out. */
  latest?: string;
  /** What to ask Rig, and the button's words. */
  ask?: { label: string; question: string };
  /** Where to get it on the maker's own site. */
  link?: { label: string; href: string };
}

/** The maker of a laptop as people write it, like "ASUS" for "ASUSTeK COMPUTER INC.". */
const laptopMaker = (pc: StillPC) => makerName(pc.parts?.chassis?.maker);

/**
 * What a laptop's maker says about its graphics driver: its own build is tested on that model, so it can be the
 * safer pick than the chip maker's newer one. Missing on a desktop or a laptop with no graphics row.
 */
export function laptopDriverNote(pc: StillPC): string | null {
  if (pc.kind !== "laptop" || !(pc.parts?.gpu || pc.graphics?.length)) return null;
  const maker = laptopMaker(pc);
  return `${maker ? `${maker}'s` : "The laptop maker's"} own graphics driver is tested on this laptop, so it can be the safer pick than the newest one from the chip maker.`;
}

/**
 * Each driver and BIOS Rig read, with where to get it. A desktop lists its parts' drivers and BIOS. A laptop gets its
 * drivers from its maker, so it leads with the maker's support site for that model, then each graphics chip (the
 * processor's own graphics included, which a laptop shows no part for) and the BIOS.
 */
export function driverRows(pc: StillPC): DriverRow[] {
  const laptop = pc.kind === "laptop";
  const parts = pc.parts ?? {};
  const rows: DriverRow[] = [];

  if (laptop) {
    const c = parts.chassis;
    const maker = laptopMaker(pc);
    const model = c?.model && real(c.model) ? (c.model.toLowerCase().startsWith(maker.toLowerCase()) ? c.model : `${maker} ${c.model}`.trim()) : "";
    if (model) {
      const href = laptopSupportPages[maker];
      rows.push({
        id: "laptop", name: model, what: "Drivers, BIOS and manual",
        link: href ? { label: `${maker} support`, href } : undefined,
        ask: href ? undefined : { label: "Ask where to get them", question: `Where do I get the drivers, BIOS and manual for my ${model}?` },
      });
    }
  }

  const fromParts: DriverRow[] = Object.entries(parts).flatMap(([id, p]): DriverRow[] => {
    const d = p.driver;
    if (!d) return [];
    const isBios = d.installed.startsWith("BIOS");
    const chip = chipMakerOf(p);
    // A desktop board's BIOS comes from the board maker's support site. A laptop's row for its maker's site comes first.
    const boardMaker = isBios && !laptop ? makerName(p.maker) : "";
    const support = boardMaker ? laptopSupportPages[boardMaker] : undefined;
    return [{
      id, name: p.name,
      what: isBios ? "BIOS" : laptop && id === "gpu" ? "Graphics driver" : `${p.type} driver`,
      installed: isBios ? d.installed.replace(/^BIOS\s*/, "") : d.installed,
      note: d.note, ...(d.basic ? { basic: true } : {}),
      latest: d.latest,
      ask: isBios ? { label: "Ask if there's a newer one", question: `Is there a newer BIOS for my ${p.name}? I have ${d.installed}.` } : askAboutDriver(d, p.name, chip),
      link: support ? { label: `${boardMaker} support`, href: support } : chip ? { label: `${chip} downloads`, href: chipDriverPages[chip] } : undefined,
    }];
  });
  // The processor's own graphics, where Windows has it turned on beside the card (or on a laptop, beside nothing): no
  // part shows it, but its driver matters as much.
  const shown = parts.gpu?.name;
  // One Windows runs with its own basic driver is listed only when its maker is known: anything else is Windows' own stand-in.
  const chips = (pc.graphics ?? []).map((g) => (usesBasicDriver({ name: g.name, basicDriver: g.basic }) ? { ...g, basic: true as const } : g)).filter((g) => g.name !== shown && (!g.basic || !!g.maker)).map((g): DriverRow => {
    const line = chipDriverLine(g);
    const href = g.maker ? chipDriverPages[g.maker] : undefined;
    return {
      id: `graphics:${g.name}`, name: g.name.replace(/\((tm|r)\)|[®™]/gi, "").replace(/\s+/g, " ").trim(), what: "Graphics driver", installed: line?.installed,
      ...(line ? { note: line.note, ...(line.basic ? { basic: true } : {}) } : {}),
      ask: line ? askAboutDriver(line, g.name, g.maker) : { label: "Ask if there's a newer one", question: `Is there a newer driver for my ${g.name}?` },
      link: href ? { label: `${g.maker} downloads`, href } : undefined,
    };
  });
  // A desktop lists them in its parts' order, the built-in graphics just after the card.
  if (!laptop) {
    const at = fromParts.findIndex((r) => r.id === "gpu") + 1 || fromParts.length;
    return [...fromParts.slice(0, at), ...chips, ...fromParts.slice(at)];
  }
  // Graphics first, the BIOS last.
  const isBios = (r: DriverRow) => r.what === "BIOS";
  return [...rows, ...fromParts.filter((r) => !isBios(r)), ...chips, ...fromParts.filter(isBios)];
}

/** The kinds of driver people look for beside the graphics, in the order they're listed. */
const LOOKED: { what: string; of: (d: { device: string; name: string; class: string; maker?: string }) => boolean }[] = [
  // The processor's or a card's own HDMI sound comes with its graphics driver, so it isn't the PC's sound.
  { what: "Sound driver", of: (d) => /^media$/i.test(d.class) && /^(HDAUDIO|USB|PCI)\\/i.test(d.device) && !/VEN_(10DE|1002)/i.test(d.device) && !/display audio|hdmi/i.test(d.name) },
  { what: "Network driver", of: (d) => /^net$/i.test(d.class) && /^(PCI|USB)\\/i.test(d.device) && !/bluetooth/i.test(d.name) },
  { what: "Bluetooth driver", of: (d) => /^bluetooth$/i.test(d.class) && /^(PCI|USB)\\/i.test(d.device) },
  { what: "Chipset driver", of: (d) => /^system$/i.test(d.class) && /^(PCI|ACPI)\\/i.test(d.device) && /^(intel|amd|advanced micro)/i.test(d.maker ?? "") },
];
const WIFI = /wi-?fi|wireless|802\.11|\bwlan\b/i;

/**
 * The sound, network, Wi-Fi, Bluetooth and chipset drivers from the drivers read, for the list the graphics and BIOS rows
 * are in, each with the page to get it from: the PC's or board's maker, whose build for that model is the one to take. The
 * chipset is dozens of devices, so it's one row with its newest driver. One on Windows' own driver says so.
 */
export function deviceDriverRows(read: DriversRead, pc: StillPC, now: number): DriverRow[] {
  const maker = pc.kind === "laptop" ? laptopMaker(pc) : makerName(pc.parts?.motherboard?.maker);
  const model = (pc.kind === "laptop" ? pc.parts?.chassis?.model : pc.parts?.motherboard?.model) ?? "";
  const support = laptopSupportPages[maker];
  const tidy = (n: string) => n.replace(/\((tm|r)\)|[®™]/gi, "").replace(/\s+/g, " ").trim();
  const row = (id: string, name: string, what: string, had?: { installed: string; note: string }): DriverRow => ({
    id: `driver:${id}`, name: tidy(name), what: what === "Network driver" && WIFI.test(name) ? "Wi-Fi driver" : what, ...(had ?? { note: "Windows' own, kept up to date by Windows Update." }),
    ask: { label: "Ask if there's a newer one", question: `Is there a newer driver for my ${tidy(name)}${model && !/unknown/i.test(model) ? `, on ${maker} ${model}` : ""}?${had ? ` I have ${had.installed}.` : " It uses the driver that comes with Windows."}` },
    link: support && !/^USB\\/i.test(id) ? { label: `${maker} support`, href: support } : undefined,
  });
  const had = (d: DeviceDriver) => {
    const date = dateWords(d.current.date), at = installedAt(d);
    return { installed: versionWords(d.current), note: [date && `Released ${date}`, at != null && `installed ${sinceWords(at, now)}`].filter(Boolean).join(", ") };
  };
  return LOOKED.flatMap(({ what, of }) => {
    const own = read.devices.filter((d) => of({ ...d, maker: d.current.provider }));
    if (what === "Chipset driver") {
      const newest = [...own].sort((a, b) => compareVersions(b.current.version, a.current.version) || b.current.date.localeCompare(a.current.date))[0];
      return newest ? [row("chipset", `${/^intel/i.test(newest.current.provider) ? "Intel" : "AMD"} chipset`, what, had(newest))] : [];
    }
    // Two devices of the same name are two of the same part, on the same driver.
    const rows = [...own.map((d) => row(d.device, d.name, what, had(d))), ...(read.windows ?? []).filter(of).map((d) => row(d.device, d.name, what))];
    return rows.filter((r, i) => rows.findIndex((x) => x.name === r.name) === i).slice(0, 4);
  });
}
