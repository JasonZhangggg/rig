// What a driver's version means, and how to get a newer one, in the same words on the graphics card's page, the Devices
// tab and the Manuals tab. Rig never downloads or installs a driver, so the steps say what to press on the maker's page
// and in its installer. A laptop starts at its own maker's site, whose driver is tested on it.

import type { ReactNode } from "react";
import { chipDriverPages, dateWords, laptopSupportPages, makerName, type StillPC } from "@rig/core";
import { OpensOutside } from "../../manuals/ManualOutline";
import { useMachineWord, useStillPC } from "../../state";

/** Whose graphics driver it is, from any of the ways its maker is written, or undefined for anyone else's. */
export const graphicsMaker = (s: string | undefined): string | undefined =>
  /nvidia/i.test(s ?? "") ? "NVIDIA" : /\bamd\b|advanced micro|\bati\b/i.test(s ?? "") ? "AMD" : /intel/i.test(s ?? "") ? "Intel" : undefined;

/** A driver's maker in a sentence, or undefined when nothing names one. */
export const driverMaker = (provider: string): string | undefined =>
  graphicsMaker(provider) ?? (/^unknown|%/i.test(provider) ? undefined : makerName(provider) || undefined);

/** The driver a device uses: its version by name, whether it's in and working, and each date with whose it is. */
export function DriverNow({ maker, version, released, installed, basic, trouble }: {
  maker?: string;
  version: string;
  /** The maker's date for it, "Oct 22, 2026". */
  released?: string | null;
  /** When it was installed here, "Dec 20 (2 days ago)". */
  installed?: string | null;
  /** Windows runs the card with its own basic driver. */
  basic?: boolean;
  /** Why Windows can't use the device now. */
  trouble?: string | null;
}) {
  const word = useMachineWord();
  if (basic) {
    return (
      <div className="drv-now">
        <p className="drv-label faint">Driver</p>
        <p className="drv-ver"><span className="drv-num">{version}</span><span className="chip warn">{maker ? `${maker}'s driver isn't installed` : "The maker's driver isn't installed"}</span></p>
        <p className="drv-since">{`It shows a picture, but games and video run poorly until ${maker ? `${maker}'s own` : "the card maker's"} driver is installed.`}</p>
      </div>
    );
  }
  const dates = [released && `Released${maker ? ` by ${maker}` : ""} on ${released}.`, installed && `Installed on this ${word} ${/^(today|yesterday)$/.test(installed) ? "" : "on "}${installed}.`].filter(Boolean).join(" ");
  return (
    <div className="drv-now">
      <p className="drv-label faint">{maker ? `${maker} driver version` : "Driver version"}</p>
      <p className="drv-ver"><span className="drv-num">{version}</span>{trouble ? <span className="chip warn">Installed, but not working</span> : <span className="chip ok">Installed and in use</span>}</p>
      {trouble && <p className="drv-since">{trouble}</p>}
      {dates && <p className="drv-since faint">{dates}</p>}
    </div>
  );
}

const Out = ({ href, children }: { href: string; children: ReactNode }) => <a className="opens-link" href={href} target="_blank" rel="noreferrer">{children}<OpensOutside /></a>;

/** The laptop's maker and model as its support site wants them. */
function laptopOf(pc: StillPC) {
  if (pc.kind !== "laptop") return null;
  const c = pc.parts?.chassis, maker = makerName(c?.maker);
  return { maker, model: c?.model, href: laptopSupportPages[maker] };
}

/** The card's name as the maker's own list has it, without the maker in front. Windows' stand-in name is no card's. */
const listName = (name: string) => (/microsoft|basic/i.test(name) ? null : name.replace(/\((tm|r)\)|[®™]/gi, "").replace(/^(nvidia|amd|intel)\s+/i, "").replace(/\s+/g, " ").trim());

/** How to get a newer driver for a graphics chip, or its first one, step by step. */
export function DriverHowTo({ maker, card, version, released, basic, back }: {
  maker?: string;
  /** What Windows calls the card. */
  card: string;
  /** The version in use, as the maker writes it, and its date. */
  version?: string;
  released?: string | null;
  basic?: boolean;
  /** What to do once it's in: Check again where the page can, else when Rig shows it. */
  back: ReactNode;
}) {
  const pc = useStillPC(), word = useMachineWord();
  const laptop = laptopOf(pc);
  const name = listName(card);
  const named = name ? <>your card, <b>{name}</b>,</> : "your card (its name is on its box, or printed on the card)";
  const newer = basic ? null
    // NVIDIA's page numbers its drivers as Rig shows them. AMD's has a number of its own, so there only the dates compare.
    : maker === "NVIDIA" && version ? <li key="newer">Compare the version there with yours, <b>{version}</b>. A higher number is newer. If it isn't higher, you're done.</li>
      : maker === "AMD" && released ? <li key="newer">Compare the release date there with yours, <b>{released}</b>. If it isn't later, you're done.</li> : null;
  const steps: ReactNode[] = [];
  if (laptop) {
    steps.push(
      <li key="laptop">Start with {laptop.href ? <Out href={laptop.href}>{laptop.maker} support</Out> : `${laptop.maker ? `${laptop.maker}'s` : "your laptop maker's"} support site`}. Search for your laptop{laptop.model && <>, <b>{laptop.model}</b>,</>} and open its drivers. Its graphics driver is tested on this laptop, so it's the safest pick.</li>,
      <li key="laptop-get">{basic ? "Download it" : "If there's a newer one, download it"}, open the file and do what it says. Then go to the last step.{maker ? ` If there isn't one, use ${maker}'s:` : ""}</li>,
    );
  }
  if (maker === "NVIDIA") {
    steps.push(
      <li key="find">Open <Out href={chipDriverPages.NVIDIA}>NVIDIA's driver page</Out>. Search for {named} and press Find.</li>,
      newer,
      <li key="get">Download the Game Ready Driver and open the file. Press Yes when Windows asks.</li>,
      <li key="choose">Choose <b>NVIDIA Graphics Driver</b>, then <b>Express</b>. The NVIDIA App is optional: the driver works without it. The screen may go black for a moment.</li>,
    );
  } else if (maker === "AMD") {
    steps.push(
      <li key="find">Open <Out href={chipDriverPages.AMD}>AMD's driver page</Out> and find {named} in the list.</li>,
      newer,
      <li key="get">Download it and open the file. Press Yes when Windows asks.</li>,
      <li key="choose">Choose <b>Express Install</b>. For the driver without AMD's app, choose <b>Additional Options</b>, then <b>Driver Only</b>. The screen may flicker for a moment.</li>,
    );
  } else if (maker === "Intel") {
    steps.push(
      <li key="find">Open <Out href={chipDriverPages.Intel}>Intel's driver page</Out>, press <b>Download now</b> and open the file. It installs Intel's own update checker.</li>,
      <li key="choose">The checker opens a page that lists what's {basic ? "missing or " : ""}newer for this {word}. {basic ? "Install the graphics driver from it." : "If it lists a graphics driver, install it. If not, you're done."} The screen may go black for a moment.</li>,
    );
  } else if (!laptop) {
    steps.push(
      <li key="find">Find who made the card's chip: NVIDIA, AMD or Intel. It's on the card's box, or printed on the card.</li>,
      <li key="get">Open <Out href={chipDriverPages.NVIDIA}>NVIDIA's</Out>, <Out href={chipDriverPages.AMD}>AMD's</Out> or <Out href={chipDriverPages.Intel}>Intel's</Out> driver page, find your card, then download the driver and open the file.</li>,
    );
  }
  return (
    <div className="drv-how">
      <p className="drv-line">{basic ? "Rig doesn't install drivers itself. Here's how:" : "Rig doesn't look for newer drivers or install them itself. Here's how to check and update:"}</p>
      <ol className="drv-steps" aria-label={basic ? "How to install the driver" : "How to update the driver"}>
        {steps}
        <li>Restart if it asks you to. {back}</li>
      </ol>
    </div>
  );
}

/** "Oct 22, 2026" for a package's own date, or null when it has none. */
export const releasedOn = (date: string): string | null => dateWords(date) || null;
