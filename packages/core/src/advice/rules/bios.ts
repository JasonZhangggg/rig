// The board and its BIOS: Resizable BAR, when an update is worth it, and AMD's voltage cap.
import { rebarAdvice, rebarListed } from "../../sheet/rebar";
import { factDate } from "../../sheet/sheet";
import { am5 } from "../cpus";
import type { Facts } from "../facts";
import { ORDER, type Basis, type NonEmpty, type Opens, type Setting } from "../model";
import { sources, type Rule, type RuleBook } from "../rule";

const from = sources({
  rebar: { url: "https://www.nvidia.com/en-us/geforce/news/geforce-rtx-30-series-resizable-bar-support/", what: "Some games gain a few percent, up to 12%. Intel's 10th Gen and up, AMD's Ryzen 5000 and up. Early RTX 30 cards may need a VBIOS update", read: "2026-12-24" },
  msiFlash: { url: "https://forum-en.msi.com/faq/article/printer/when-should-i-upgrade-my-bios", what: "Flash to fix a problem or for something you need. It rarely enhances performance, and can fail", read: "2026-12-24" },
  soc: { url: "https://www.tomshardware.com/news/amd-issues-follow-up-statement-on-ryzen-burnout-issues-limits-soc-voltages", what: "27 April 2023: AMD caps SoC voltage at 1.3 V in new BIOSes. EXPO still works", read: "2026-12-24" },
});
const BIOS: Opens = { label: "Open the BIOS page", go: "pc", part: "motherboard", tab: "bios" };
const read = (say: string): Basis => ({ kind: "read", say });
const maker = (say: string, url: string): Basis => ({ kind: "maker", say, url });

/** AMD's cap came at the end of April 2023, so a BIOS from before May may lack it. The month is Rig's reading of that date. */
const CAP = "2023-05";
const biosDate = (l: Facts) => l.text("motherboard.biosDate");
export const oldAm5Bios = (l: Facts) => { const d = biosDate(l); return am5(l) && !!d && /^\d{4}-\d\d/.test(d) && d < CAP; };

const socVolts: Rule = {
  id: "bios.soc",
  advise(l) {
    const v = l.reading("cpu.volt.soc"), cap: Basis = { kind: "maker", say: "AMD capped SoC voltage at 1.3 V.", url: from.soc.url };
    if (!am5(l) || l.input.pc.kind !== "tower") return null;
    if (oldAm5Bios(l)) return {
      id: "bios.soc", part: "motherboard", state: "careful", order: ORDER.safety, title: "Update BIOS before EXPO",
      set: [{ what: "BIOS", now: factDate(biosDate(l)!), to: "May 2023 or newer" }], gain: "SoC capped at 1.3 V", risk: "low", why: "Older ones could give Ryzen 7000 too much voltage.",
      steps: ["Get the newest BIOS from the board maker's page.", "Write down your BIOS settings. An update resets them.", "Update, and don't cut the power."], test: ["Rig shows the new BIOS date after the restart."], undo: ["Don't go back to the old BIOS."],
      basis: [read(`BIOS from ${factDate(biosDate(l)!)}.`), cap], opens: BIOS,
    };
    // 0.02 V is Rig's allowance for how the sensor reads.
    return v !== undefined && v > 1.32 ? {
      id: "bios.soc", part: "motherboard", state: "careful", order: ORDER.safety, title: "SoC voltage too high",
      set: [{ what: "SoC voltage", now: `${v.toFixed(2)} V`, to: "Auto, 1.30 V at most" }], gain: "Back under AMD's cap", risk: "low", steps: ["Set SoC voltage to Auto in BIOS setup.", "Still high? Update the BIOS."], test: ["Look at SoC voltage in Sensors."], undo: ["Nothing to undo."],
      basis: [read(`SoC voltage reads ${v.toFixed(2)} V.`), cap], opens: BIOS,
    } : null;
  },
};

const rebar: Rule = {
  id: "bios.rebar",
  advise(l) {
    const card = l.units("gpu")[0];
    if (!card) return null;
    const { state, checks } = rebarAdvice(card, l.text("motherboard.model")), off = (id: string) => checks.some((c) => c.id === id && c.ok === false);
    const nvidia = /nvidia|geforce/i.test(card.name), gain: Basis = maker("NVIDIA: a few percent, up to 12%. Its driver picks the games.", from.rebar.url), base = { id: "bios.rebar", part: "motherboard" as const, order: ORDER.small };
    if (state === "on") return { ...base, state: "right", title: "Resizable BAR is on", basis: [read("On for this card."), ...(nvidia ? [gain] : [])] };
    if (state !== "off") return null;
    if (off("gpt") || off("uefi")) return { ...base, state: "blocked", title: "No Resizable BAR yet", by: "Windows starts the old way (CSM)", basis: [read("Windows doesn't start in UEFI mode from a GPT drive."), ...(nvidia ? [gain] : [])] };
    if (off("driver")) return { ...base, state: "blocked", title: "No Resizable BAR yet", by: "The graphics driver is too old", basis: [read("The graphics driver doesn't support it."), ...(nvidia ? [gain] : [])] };
    const listed = !nvidia || rebarListed(l.units("cpu")[0]?.name, false) !== false;
    const set: NonEmpty<Setting> = [...(off("csm") ? [{ what: "CSM", now: "On", to: "Off" }] : []), ...(off("above4g") ? [{ what: "Above 4G Decoding", now: "Off", to: "On" }] : []), { what: "Re-Size BAR", now: "Off", to: "On" }];
    return {
      ...base, state: "try", title: "Turn on Resizable BAR", set, gain: !listed ? "If your board has it" : nvidia ? "Up to 12%, some games" : "A few percent, some games", risk: "low",
      // Not on NVIDIA's list, it may not be there at all, so it goes last.
      ...(listed ? {} : { order: ORDER.last, why: "NVIDIA lists Intel's 10th Gen and up, so this board may lack it." }),
      steps: [...(set.length > 1 ? ["Set them in this order in BIOS setup."] : ["Turn it on in BIOS setup."]), listed ? "Not in the BIOS? Look for a newer one." : "Not in the BIOS? Then there's nothing to do.", ...(nvidia && /RTX (3060 Ti|3070|3080|3090)\b(?! Ti)/.test(card.name) ? ["Still off? The card may need its maker's VBIOS update."] : [])],
      test: ["Rig's graphics page says On after the restart."], undo: ["Turn Re-Size BAR off again."],
      basis: [read("Off for this card."), nvidia ? gain : { kind: "test", say: "NVIDIA's own tests on its cards: up to 12%.", url: from.rebar.url }], opens: { label: "See each check", go: "pc", part: "gpu", tab: "specs", detail: "rebar" },
    };
  },
};

const update: Rule = {
  id: "bios.update",
  advise(l) {
    const v = l.text("motherboard.biosVersion"), date = biosDate(l);
    if (!v || !date || l.input.pc.kind !== "tower" || oldAm5Bios(l) || l.text("cpu.vminFix")?.startsWith("Missing")) return null;
    return {
      id: "bios.update", part: "motherboard", state: "right", order: ORDER.last, title: "BIOS update: no rush", is: `${v}, ${factDate(date)}`, why: "Update to fix something. It resets every setting, XMP too.",
      basis: [read(`BIOS ${v}, ${factDate(date)}.`), maker("MSI: a new BIOS rarely makes a PC faster.", from.msiFlash.url)], opens: BIOS,
    };
  },
};

export const biosRules: RuleBook = { sources: from, rules: [socVolts, rebar, update] };
