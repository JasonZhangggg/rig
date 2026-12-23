// Which driver each graphics chip uses, from one fact: the display driver Windows uses for it. The part's page, the
// Manuals tab, Share a report, the checks and Ask all say it from here, so no two of them can disagree.
//
// A maker's driver is there whichever way it went in: from the maker's site, from Windows Update or as a bare .inf.
// The makers' own apps (the NVIDIA app, GeForce Experience, AMD Software, Intel's assistant) are never looked for here,
// since a driver works without them. Until a maker's driver is in, Windows runs the card with a basic one of its own.

import { problemWords } from "./devices";
import type { Driver, GraphicsChip } from "./model";
import type { Inventory } from "./telemetry";

type Gpu = Inventory["gpus"][number];

/** Who makes a chip and its driver. */
export const chipMaker: Record<Gpu["vendor"], string | undefined> = { nvidia: "NVIDIA", amd: "AMD", intel: "Intel", other: undefined };

/** Windows' own basic driver. A helper from before it said so still gives the name Windows shows for it. */
const BASIC_NAME = /microsoft basic (display|render)/i;

/** The date Microsoft gives every driver that comes with Windows, as the helper writes it. A graphics maker's own never has it, so it tells the basic one apart in any language. */
const WINDOWS_OWN_DATE = "Jun 21, 2006";

/** Whether Windows runs this chip with its own basic driver, because no maker's driver is in. */
export const usesBasicDriver = (g: { name: string; basicDriver?: boolean; driverDate?: string }) => g.basicDriver === true || BASIC_NAME.test(g.name) || g.driverDate === WINDOWS_OWN_DATE;

/** Why Windows can't run a chip, in the Devices tab's words with Device Manager's code: "It stopped after it reported a problem (code 43)." */
export function chipProblem(code: number): string {
  const p = problemWords(code);
  return `It ${p.short}${p.known ? ` (code ${code})` : ""}.`;
}

/** What the driver line says for a chip on Windows' own driver. */
export const BASIC_DRIVER = "Windows' basic driver";

/** Each chip Windows lists, with its driver. Windows' own version is left out: an older helper turned it into a number like NVIDIA's. */
export const graphicsChips = (gpus: readonly Gpu[]): GraphicsChip[] => gpus.map((g) => {
  const basic = usesBasicDriver(g);
  return {
    name: g.name, maker: chipMaker[g.vendor], integrated: g.integrated,
    ...(basic ? { basic: true as const } : { driver: g.driverVersion, ...(g.driverDate ? { driverDate: g.driverDate } : {}) }),
    ...(g.problem ? { problem: g.problem } : {}),
  };
});

/** "NVIDIA 566.36", "Windows' basic driver", or nothing when Windows gives no version. */
export const chipDriver = (c: GraphicsChip): string | undefined => (c.basic ? BASIC_DRIVER : c.driver ? `${c.maker ?? "Driver"} ${c.driver}` : undefined);

/** The driver line of the graphics card's part. The date is the one the maker gave the driver, not the day it went in. A card Windows can't run says that instead. */
export function chipDriverLine(c: GraphicsChip): Driver | undefined {
  const installed = chipDriver(c);
  if (!installed) return undefined;
  if (c.basic) return { installed, note: c.maker ? `${c.maker}'s driver isn't in yet.` : "", basic: true };
  return { installed, note: c.problem ? chipProblem(c.problem) : c.driverDate ? `From ${c.driverDate}.` : "" };
}

/** The date in a driver's or BIOS's note, "Oct 22, 2026", or null. An older Rig wrote the maker's date as "Installed Oct 22, 2026." */
export const datedOn = (note: string | undefined): string | null => /^(?:From|Installed) (.+?)\.?$/.exec(note ?? "")?.[1] ?? null;

/** A driver's note inside a line: "released Oct 22, 2026", "NVIDIA's driver isn't in yet", or null when there's nothing to say. */
export const noteWords = (note: string | undefined): string | null => (datedOn(note) ? `released ${datedOn(note)}` : note?.replace(/\.$/, "") || null);

/** What to ask about a chip's driver, and the button's words: whether there's a newer one, or how to get the maker's first one. */
export function askAboutDriver(d: Pick<Driver, "installed" | "basic">, name: string, maker: string | undefined): { label: string; question: string } {
  if (d.basic) return { label: "Ask how to install it", question: `How do I install ${maker ?? "the maker"}'s driver for my graphics card? Windows runs it with its own basic driver now.` };
  return { label: "Ask if there's a newer one", question: `Is there a newer driver for my ${name}? I have ${d.installed}.` };
}

/** The makers' apps that come beside a driver, or don't. */
const MAKER_APPS: Record<string, string> = { NVIDIA: "the NVIDIA app and GeForce Experience", AMD: "AMD Software (Adrenalin)", Intel: "Intel's Driver & Support Assistant and Graphics Software" };

/** One chip's driver as a plain statement for Ask, so whether it's installed never has to be worked out from anything else. */
export function chipDriverFact(c: GraphicsChip): string {
  const apps = c.maker ? MAKER_APPS[c.maker] : undefined;
  if (c.basic) return `When Rig last read it, Windows ran it with its own basic display driver, so no driver from ${c.maker ?? "the card's maker"} was in use. If the person says one is installed, read Win32_VideoController again before saying it isn't.`;
  if (!c.driver) return "Windows gave no driver version for it, so Rig doesn't know which driver it uses. Read Win32_VideoController before saying anything about its driver.";
  return `${c.maker ? `${c.maker}'s driver` : "Its driver"} ${c.driver} is installed${c.problem ? "" : " and in use"}${c.driverDate ? ` (${c.maker ?? "the maker"} dated it ${c.driverDate}; that isn't the day it was installed)` : ""}.${c.problem ? ` But Windows can't use it now: ${chipProblem(c.problem)} That isn't a missing driver.` : ""}${apps ? ` It needs no app: ${apps} ${/ and /.test(apps) ? "are" : "is"} optional.` : ""}`;
}

/**
 * The same in one short sentence, for a read that could look like "the driver isn't there". Null for a chip on Windows'
 * basic driver or with no version: the read may be newer than what Rig knows, so nothing here may speak against it.
 */
export const chipDriverInUse = (c: GraphicsChip): string | null =>
  c.basic || !c.driver ? null : `Windows uses ${c.maker ? `${c.maker}'s driver` : "driver"} ${c.driver} for the ${c.name}, so its driver is installed.`;
