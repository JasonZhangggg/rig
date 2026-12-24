// Resizable BAR in plain words: whether it's on, which of the things it needs is missing, and what to change. The facts
// are the sheet's own (fields/gpu.json, "rebar").
import { builtIn, gpuCard } from "./derive/gpu";
import type { UnitFacts } from "./model";
import { factOf } from "./sheet";

export interface RebarCheck {
  id: "hardware" | "driver" | "os64" | "gpt" | "uefi" | "csm" | "above4g" | "bios";
  label: string;
  /** null: Rig can't tell. */
  ok: boolean | null;
  /** What to change when it isn't ok, in one short line, and how with what to watch for. */
  step?: string;
  /** What goes wrong when it's done carelessly, said beside it. */
  careful?: string;
  fix?: string;
}
export interface RebarAdvice {
  /** cant: this card has no use for it, whatever is changed. */
  state: "on" | "off" | "cant" | "unknown";
  /** In the order to put them right. */
  checks: RebarCheck[];
  /** The one thing to do next, or that there's nothing to do. */
  next: string;
  /** The chip's maker doesn't list this processor for it, so the board may have no such setting. Left out when it does, or when Rig can't tell. */
  unlisted?: true;
}

/** The chip maker's PCI number. */
const unitVendor = (u: UnitFacts) => { const v = factOf(u, "gpu.ids"); return typeof v === "string" ? v.slice(0, 4).toLowerCase() : undefined; };

/** NVIDIA: "GeForce RTX 3060 Ti, 3070, 3080 and 3090 desktop graphics cards may require a VBIOS update." The RTX 3060 and later came with it. */
const EARLY = /RTX (3060 Ti|3070|3080|3090)$/;

/**
 * Whether the card's maker lists the processor for it. NVIDIA: Intel's 10th generation and AMD's Ryzen 5000 on, with their
 * boards (nvidia.com, "GeForce RTX 30 Series Performance Accelerates With Resizable BAR Support"). AMD: Ryzen 3000 on, and
 * Intel's 10th generation. Undefined for a processor this can't place.
 */
export function rebarListed(processor: string | undefined, amdCard: boolean): boolean | undefined {
  const name = processor?.replace(/\((R|TM)\)/gi, "") ?? "";
  if (/Core Ultra/i.test(name)) return true;
  const intel = /Core i[3579]-(\d{4,5})/i.exec(name)?.[1];
  // "9700" is the 9th generation, "10700" the 10th, and "1165G7" the 11th.
  if (intel) return intel.length === 5 || intel.startsWith("1");
  const ryzen = /Ryzen (?:AI |Threadripper |PRO )*(?:[3579] )?(?:PRO )?(\d)\d{3}/i.exec(name)?.[1];
  if (ryzen) return Number(ryzen) >= (amdCard ? 3 : 5);
  return /\bFX-|\bAthlon|\bA\d+-|Core2|Core 2|Pentium|Celeron/i.test(name) ? false : undefined;
}

export function rebarAdvice(unit: UnitFacts, boardName?: string, processor?: string): RebarAdvice {
  const says = (id: string) => { const v = factOf(unit, `gpu.rebar.${id}`); return typeof v === "boolean" ? v : null; };
  const on = says("on"), hardware = says("hardware"), uefi = says("uefi"), gpt = says("gpt");
  const card = gpuCard(unit), laptop = card?.kind === "laptop";
  const board = boardName?.trim() || (laptop ? "this laptop" : "this board");

  // Windows installed the old way stops starting the moment CSM goes off, so that comes with its warning.
  const csmFix = uefi === false || gpt === false
    ? "Not yet: Windows was installed the old way on this PC and won't start with CSM off. Change its drive to GPT first, then turn CSM off in BIOS setup."
    : "Turn CSM off in BIOS setup. It may be under Boot, as \"CSM\" or \"Legacy\". Windows here already starts the new way (UEFI), so it still will. An older drive with its own system on it won't.";
  const checks: RebarCheck[] = ([
    { id: "hardware", label: "The card supports it", ok: hardware, step: "The card can't do it", fix: "Only a newer card can: NVIDIA's RTX 30 series and up, AMD's RX 5000 series and up, or Intel Arc." },
    { id: "os64", label: "64-bit Windows", ok: says("os64"), step: "Install 64-bit Windows", fix: "Install 64-bit Windows." },
    { id: "driver", label: "The graphics driver supports it", ok: says("driver"), step: "Update the graphics driver", fix: "Update the graphics driver." },
    { id: "gpt", label: "Windows' drive is GPT", ok: gpt, step: "Change Windows' drive to GPT", careful: "Back up first", fix: "Change Windows' drive to GPT. Back up first. The PC may not start until BIOS setup is switched to UEFI." },
    { id: "uefi", label: "Windows starts in UEFI mode", ok: uefi, step: "Start Windows in UEFI mode", fix: gpt === false ? "After the drive is GPT, set the boot mode to UEFI in BIOS setup." : "Set the boot mode to UEFI in BIOS setup." },
    { id: "csm", label: "CSM is off", ok: says("csm"), step: "Turn CSM off in the BIOS", ...(uefi === false || gpt === false ? { careful: "Only after the drive is GPT" } : {}), fix: csmFix },
    { id: "above4g", label: "Above 4G Decoding is on", ok: says("above4g"), step: "Turn on Above 4G Decoding", fix: "In BIOS setup, turn on Above 4G Decoding. Do this before Re-Size BAR, which often shows only after it." },
    { id: "bios", label: "Resizable BAR is on in BIOS setup", ok: says("bios"), step: "Turn on Re-Size BAR Support", fix: "In BIOS setup, turn on Re-Size BAR Support. It may be called Resizable BAR or Smart Access Memory." },
  ] satisfies RebarCheck[]).map(({ step, careful, fix, ...c }) => (c.ok === false ? { ...c, step, ...(careful ? { careful } : {}), fix } : c));

  if (on === true) return { state: "on", checks, next: "It's on. Nothing to change." };
  if (builtIn(unit)) return { state: "cant", checks: [], next: "These graphics are built into the processor and already reach all of their memory. There's nothing to turn on." };
  if (hardware === false) return { state: "cant", checks, next: "This card is from before Resizable BAR, so there's nothing to turn on." };
  if (on === null) return { state: "unknown", checks, next: "Rig can't tell whether it's on. Your graphics driver's own control panel shows it." };

  const unlisted = rebarListed(processor, unitVendor(unit) === "1002") === false ? { unlisted: true as const } : {};
  const missing = checks.filter((c) => c.ok === false);
  const first = missing[0];
  if (!first) return { state: "off", checks, ...unlisted, next: "It's off, and Rig can't tell which setting holds it back. Look in BIOS setup for Above 4G Decoding, then Re-Size BAR Support, and turn both on." };
  if (first.id !== "bios") return { state: "off", checks, ...unlisted, next: first.fix! + ((first.id === "csm" || first.id === "above4g") && missing[1]?.id === "bios" ? " Then turn on Re-Size BAR Support there." : "") };
  if (unlisted.unlisted) return {
    state: "off", checks, unlisted: true,
    next: `${processor} isn't on the card maker's list for it, so ${board} may not have the setting. Look for Re-Size BAR Support in BIOS setup. If it isn't there, there's nothing to do.`,
  };
  return {
    state: "off", checks,
    next: [
      "Everything else is ready. Restart into BIOS setup and turn on Re-Size BAR Support (some boards call it Resizable BAR or Smart Access Memory), then save.",
      laptop ? `If there's no such setting, ${board}'s maker may add it in a newer BIOS, or may not offer it on this model.` : `If there's no such setting, look for a newer BIOS for ${board} on its maker's page. Boards from before 2021 only got it in an update, and some never did.`,
      card && EARLY.test(card.name) ? "If it stays off after that, the card needs a VBIOS update from its maker: the first cards of this model were sold without it." : "",
    ].filter(Boolean).join(" "),
  };
}

/**
 * Whether NVIDIA lists a processor's design for Resizable BAR: Intel's 10th Gen and up, AMD's Ryzen 5000 and up, as of its
 * page of 30 March 2021 (https://www.nvidia.com/en-us/geforce/news/geforce-rtx-30-series-resizable-bar-support/). An older one may still get it from
 * its board's maker. Null for a name Rig can't place.
 */
export function rebarListed(codeName: string | undefined): boolean | null {
  if (!codeName) return null;
  if (/^(Skylake|Kaby Lake|Coffee Lake|Summit Ridge|Raven Ridge|Pinnacle Ridge|Picasso|Matisse|Renoir)/.test(codeName)) return false;
  return /^(Comet|Rocket|Alder|Raptor|Arrow) Lake|^(Vermeer|Cezanne|Raphael|Phoenix|Hawk Point|Granite Ridge)/.test(codeName) ? true : null;
}
