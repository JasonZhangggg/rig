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
  /** What to change when it isn't ok. */
  fix?: string;
}
export interface RebarAdvice {
  /** cant: this card has no use for it, whatever is changed. */
  state: "on" | "off" | "cant" | "unknown";
  /** In the order to put them right. */
  checks: RebarCheck[];
  /** The one thing to do next, or that there's nothing to do. */
  next: string;
}

/** NVIDIA: "GeForce RTX 3060 Ti, 3070, 3080 and 3090 desktop graphics cards may require a VBIOS update." The RTX 3060 and later came with it. */
const EARLY = /RTX (3060 Ti|3070|3080|3090)$/;

export function rebarAdvice(unit: UnitFacts, boardName?: string): RebarAdvice {
  const says = (id: string) => { const v = factOf(unit, `gpu.rebar.${id}`); return typeof v === "boolean" ? v : null; };
  const on = says("on"), hardware = says("hardware"), uefi = says("uefi"), gpt = says("gpt");
  const card = gpuCard(unit), laptop = card?.kind === "laptop";
  const board = boardName?.trim() || (laptop ? "this laptop" : "this board");

  // Windows installed the old way stops starting the moment CSM goes off, so that comes with its warning.
  const csmFix = uefi === false || gpt === false
    ? "Not yet: Windows was installed the old way on this PC and won't start with CSM off. Change its drive to GPT first, then turn CSM off in BIOS setup."
    : "Turn CSM off in BIOS setup. It may be under Boot, as \"CSM\" or \"Legacy\". Windows here already starts the new way (UEFI), so it still will. An older drive with its own system on it won't.";
  const checks: RebarCheck[] = ([
    { id: "hardware", label: "The card supports it", ok: hardware, fix: "Only a newer card can: NVIDIA's RTX 30 series and up, AMD's RX 5000 series and up, or Intel Arc." },
    { id: "os64", label: "64-bit Windows", ok: says("os64"), fix: "Install 64-bit Windows." },
    { id: "driver", label: "The graphics driver supports it", ok: says("driver"), fix: "Update the graphics driver." },
    { id: "gpt", label: "Windows' drive is GPT", ok: gpt, fix: "Change Windows' drive to GPT. Back up first. The PC may not start until BIOS setup is switched to UEFI." },
    { id: "uefi", label: "Windows starts in UEFI mode", ok: uefi, fix: gpt === false ? "After the drive is GPT, set the boot mode to UEFI in BIOS setup." : "Set the boot mode to UEFI in BIOS setup." },
    { id: "csm", label: "CSM is off", ok: says("csm"), fix: csmFix },
    { id: "above4g", label: "Above 4G Decoding is on", ok: says("above4g"), fix: "In BIOS setup, turn on Above 4G Decoding. Do this before Re-Size BAR, which often shows only after it." },
    { id: "bios", label: "Resizable BAR is on in BIOS setup", ok: says("bios"), fix: "In BIOS setup, turn on Re-Size BAR Support. It may be called Resizable BAR or Smart Access Memory." },
  ] satisfies RebarCheck[]).map(({ fix, ...c }) => (c.ok === false ? { ...c, fix } : c));

  if (on === true) return { state: "on", checks, next: "It's on. Nothing to change." };
  if (builtIn(unit)) return { state: "cant", checks: [], next: "These graphics are built into the processor and already reach all of their memory. There's nothing to turn on." };
  if (hardware === false) return { state: "cant", checks, next: "This card is from before Resizable BAR, so there's nothing to turn on." };
  if (on === null) return { state: "unknown", checks, next: "Rig can't tell whether it's on. Your graphics driver's own control panel shows it." };

  const missing = checks.filter((c) => c.ok === false);
  const first = missing[0];
  if (!first) return { state: "off", checks, next: "It's off, and Rig can't tell which setting holds it back. Look in BIOS setup for Above 4G Decoding, then Re-Size BAR Support, and turn both on." };
  if (first.id !== "bios") return { state: "off", checks, next: first.fix! + ((first.id === "csm" || first.id === "above4g") && missing[1]?.id === "bios" ? " Then turn on Re-Size BAR Support there." : "") };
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
