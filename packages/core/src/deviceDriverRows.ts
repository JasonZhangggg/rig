// The Manuals tab's rows for the drivers read from Windows (drivers.ts), beside the ones driverRows makes from the parts.
// Apart from manualParts.ts, which the health check loads: drivers.ts loads the health check back.
import { compareVersions, dateWords, installedAt, sinceWords, versionWords, type DeviceDriver, type DriversRead } from "./drivers";
import { laptopMaker, laptopSupportPages, makerName, type DriverRow } from "./manualParts";
import type { StillPC } from "./model";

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
      const newest = [...own].sort((a, b) => b.current.date.localeCompare(a.current.date) || compareVersions(b.current.version, a.current.version))[0];
      return newest ? [row("chipset", `${/^intel/i.test(newest.current.provider) ? "Intel" : "AMD"} chipset`, what, had(newest))] : [];
    }
    // Two devices of the same name are two of the same part, on the same driver.
    const rows = [...own.map((d) => row(d.device, d.name, what, had(d))), ...(read.windows ?? []).filter(of).map((d) => row(d.device, d.name, what))];
    return rows.filter((r, i) => rows.findIndex((x) => x.name === r.name) === i).slice(0, 4);
  });
}
