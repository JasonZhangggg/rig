// Intel Optane Memory: a small, very fast cache module that speeds up a slower drive. Rig reads whether it's in use
// from what Windows shows, as Intel documents it, and never guesses:
// - With acceleration on, Windows lists one drive for the pair, named like "Intel Optane+477GBSSD", and the module no
//   longer shows on its own (Intel support articles 000088764 and 000023991).
// - With it off, the module is a drive of its own (article 000023990), small and usually with no volume.
// - Acceleration needs the board's SATA controller in RAID (Intel RST Premium) mode with Intel's RST driver; AHCI and IDE
//   don't work (article 000056844). Changing that mode on an installed Windows makes it unbootable, so Intel's way is a
//   fresh install (article 000037950).
// - It can speed up one SATA drive, the Windows drive or a data drive; not an NVMe drive (article 000025074).
// - It's turned off in Intel's app: Intel Optane Memory tab, Disable, then restart (article 000024626).
// Rig gives every option as steps: the SATA mode is on Rig's never list, and Intel's tools aren't Rig's to run.

import type { OptaneOption, OptaneView } from "./model";
import type { Disk, Inventory, StorageSetup, Volume } from "./telemetry";
import { diskSpaceGb, spaceText } from "./space";

/** Optane Memory modules: MEMPEK1W (Optane Memory), MEMPEK1J (M10), and the family's other letters. */
const MODULE = /\bMEMPEK1([A-Z])(\d{3})G/i;
/** Optane Memory H10 (HBRPEKNX) and H20 (HBRPEKNL): an Optane cache and a QLC SSD on one M.2 card. */
const H_SERIES = /\bHBRPEKN([XL])/i;
/** The pair as Windows lists it with acceleration on: "Intel Optane+477GBSSD", the accelerated drive after the plus. */
const PAIRED = /optane(?:\(tm\))?\s*\+\s*(\d+(?:\.\d+)?)\s*GB\s*(SSD|HDD)?/i;

export const isOptaneModule = (model: string) => MODULE.test(model) || H_SERIES.test(model);
export const isOptanePair = (model: string) => PAIRED.test(model);

/** "Intel Optane Memory M10 16 GB". */
export function optaneModuleName(model: string): string {
  const m = MODULE.exec(model);
  if (m) return `Intel Optane Memory${m[1].toUpperCase() === "J" ? " M10" : ""} ${Number(m[2])} GB`;
  const h = H_SERIES.exec(model);
  return h ? `Intel Optane Memory ${h[1].toUpperCase() === "X" ? "H10" : "H20"}` : "Intel Optane Memory";
}

/** The pair's drive in plain words: "477 GB SSD with Intel Optane". */
export function optanePairName(model: string): string {
  const m = PAIRED.exec(model);
  if (!m) return "Drive with Intel Optane";
  return `${Math.round(Number(m[1]))} GB ${m[2]?.toUpperCase() === "HDD" ? "hard drive" : m[2] ? "SSD" : "drive"} with Intel Optane`;
}

const lettersOn = (d: Disk, vols: Volume[]) => (d.number == null ? [] : vols.filter((v) => v.disk === d.number).map((v) => v.letter.toUpperCase()));

/** The RST driver Intel lists for the processor's generation, where Rig knows it. */
function rstFor(cpu: string): string | undefined {
  return /\bi[3579]-[89]\d{3}/i.test(cpu) ? "17.11.3, Intel's driver for 8th and 9th gen" : undefined;
}

/** Intel's apps by name. */
const APP_NAME: Record<string, string> = { oms: "Intel Optane Memory and Storage Management", rst: "Intel Rapid Storage Technology", optane: "Intel Optane Memory" };

/**
 * What Rig knows about the PC's Optane Memory module, or undefined when it has none. `name(d)` is how the screens name a
 * drive. `state` is "on" only when Windows shows the pair, "off" only when the module shows on its own, else "unknown".
 */
export function optaneOf(inv: Pick<Inventory, "disks" | "volumes" | "cpu" | "board" | "storage">, name: (d: Disk) => string): OptaneView | undefined {
  const modules = inv.disks.filter((d) => isOptaneModule(d.model));
  const pair = inv.disks.find((d) => isOptanePair(d.model));
  if (!modules.length && !pair) return undefined;
  const mod = modules[0];
  const h = modules.length > 0 && modules.every((d) => H_SERIES.test(d.model));
  // An H10 or H20 shows as two drives when acceleration is off; one alone could be either part.
  const state: OptaneView["state"] = pair && !modules.length ? "on" : !pair && (!h || modules.length > 1) ? "off" : "unknown";
  const storage: StorageSetup | undefined = inv.storage;
  const intel = /intel/i.test(inv.cpu.name);
  const windows = inv.disks.find((d) => lettersOn(d, inv.volumes).includes("C:"));
  // Drives it could speed up: SATA drives inside the PC.
  const candidates = inv.disks.filter((d) => d !== mod && d !== pair && !d.external && !isOptaneModule(d.model) && (d.media === "ssd" || d.media === "hdd"))
    .map((d) => ({ name: name(d), media: d.media as "ssd" | "hdd", volumes: lettersOn(d, inv.volumes), system: d === windows }));
  const mode = storage?.mode ?? "unknown";
  const intelDriver = !!storage?.driver && /^iastor/i.test(storage.driver);
  const view: OptaneView = {
    module: mod ? optaneModuleName(mod.model) : "Intel Optane Memory",
    ...(mod?.number != null ? { disk: mod.number } : {}),
    ...(mod ? { sizeGb: Math.round(diskSpaceGb(mod.sizeGb)) } : {}),
    state,
    ...(state === "on" && pair ? { accelerating: { name: optanePairName(pair.model), volumes: lettersOn(pair, inv.volumes), hdd: /HDD/i.test(pair.model) } } : {}),
    mode,
    ...(storage?.driver ? { driver: { service: storage.driver, intel: intelDriver, ...(storage.driverVersion ? { version: storage.driverVersion } : {}) } } : {}),
    apps: (storage?.apps ?? []).map((a) => APP_NAME[a]).filter(Boolean),
    ...(storage ? {} : { unread: true }),
    candidates,
    ...(windows ? { windows: { name: name(windows), media: windows.media, canSpeedUp: windows.media === "ssd" || windows.media === "hdd" } } : {}),
    intel,
    verdict: { tone: "info", text: "" },
    options: [],
  };
  view.verdict = verdictOf(view);
  view.options = optionsOf(view);
  return view;
}

/** What it means for this PC, in a sentence or two. */
function verdictOf(o: OptaneView): OptaneView["verdict"] {
  if (!o.intel) return { tone: "warn", text: "This PC can't use it for speed: Optane acceleration works only on Intel boards with Intel's RST driver." };
  if (o.state === "unknown") return { tone: "info", text: "Rig can't tell whether it's speeding up a drive. Intel's app shows it on its Intel Optane Memory tab." };
  if (o.state === "on") {
    return o.accelerating?.hdd
      ? { tone: "ok", text: "It's doing what it was built for: making a hard drive feel quicker." }
      : { tone: "info", text: "It's speeding up an SSD, which gains little: Optane was built for hard drives. It's fine to leave it on." };
  }
  const hdd = o.candidates.find((c) => c.media === "hdd");
  const nvmeWindows = o.windows && !o.windows.canSpeedUp ? `It can't speed up ${o.windows.name}, your Windows drive, since it's an NVMe SSD. ` : "";
  if (hdd) return { tone: "info", text: `${nvmeWindows}It could make ${hdd.name} feel quicker, which is what Optane was built for. Setting it up means switching SATA mode, which needs Windows reinstalled unless it's already on RAID.` };
  if (o.candidates.length) {
    const ssd = o.candidates[0];
    return { tone: "info", text: `Little to gain here. ${nvmeWindows}${ssd.name} is an SSD already, and Optane was built to speed up hard drives.` };
  }
  return { tone: "info", text: `Nothing here for it to speed up: it works only with SATA drives. ${o.windows && !o.windows.canSpeedUp ? `${o.windows.name} is an NVMe SSD.` : ""}`.trim() };
}

function optionsOf(o: OptaneView): OptaneOption[] {
  if (!o.intel) return o.state === "off" ? ["extra"] : [];
  if (o.state === "on") return ["off"];
  if (o.state === "unknown") return ["setup", "off"];
  return o.candidates.some((c) => c.media === "hdd") ? ["setup", "extra"] : o.candidates.length ? ["extra", "setup"] : ["extra"];
}

/** Each option's button. */
export const optaneOptionLabel: Record<OptaneOption, string> = {
  setup: "Set up acceleration",
  off: "Turn acceleration off",
  extra: "Use it as a small extra drive",
};

/** What each option gets this PC, in a few words, under its name on the card. */
export function optaneOptionHint(o: OptaneView, option: OptaneOption): string {
  switch (option) {
    case "setup": {
      const t = o.candidates.find((c) => c.media === "hdd") ?? o.candidates[0];
      const what = t ? t.volumes.join(", ") || t.name : "a SATA drive";
      return `Speeds up ${what}. ${o.mode === "raid" ? "No reinstall needed." : "Needs a fresh Windows install."}`;
    }
    case "off": return "Stops the cache. Back up first.";
    case "extra": return `${o.sizeGb != null ? spaceText(o.sizeGb) : "A little"} of fast space with its own letter.`;
  }
}

/** The option that fits this PC best, when one does: the first, while the module is idle and there's a choice. */
export const optaneBestOption = (o: OptaneView): OptaneOption | undefined => (o.state === "off" && o.options.length > 1 ? o.options[0] : undefined);

/** The question a button asks the chat. */
export function optaneQuestion(o: OptaneView, option: OptaneOption, pcName: string): string {
  switch (option) {
    case "setup": return `How do I set up Intel Optane acceleration on ${pcName}? Show me the steps for my ${o.module}.`;
    case "off": return `How do I turn Intel Optane acceleration off on ${pcName}? Show me the steps.`;
    case "extra": return `How do I use my ${o.module} on ${pcName} as a small extra drive? Show me the steps.`;
  }
}

/** Picks the option a question asks for, for the demo's answers. */
export function optaneOptionAsked(q: string): OptaneOption | undefined {
  if (!/optane/i.test(q)) return undefined;
  if (/extra drive|small drive|as a drive/i.test(q)) return "extra";
  if (/turn .*off|disable|switch .*off/i.test(q)) return "off";
  if (/set up|setup|enable|turn .*on/i.test(q)) return "setup";
  return undefined;
}

/** How the step done in the BIOS starts: only with the backup and the install USB ready, since Windows as it is stops starting. */
const BIOS_STEP = "With the backup and USB ready, restart into the BIOS and";

/**
 * Which of an option's steps is done in the BIOS, counted from 1, so the restart into it sits at that step and not
 * before the backup and the install USB. None when the option never goes into the BIOS.
 */
export function optaneFirmwareStep(o: OptaneView, option: OptaneOption, ctx: { cpu: string; boardMaker?: string }): number | undefined {
  if (option !== "setup" || o.mode === "raid") return undefined;
  const i = optaneSteps(o, option, ctx).findIndex((s) => s.startsWith(BIOS_STEP));
  return i < 0 ? undefined : i + 1;
}

/** The steps for one option, as show_steps takes them: short sentences, in order, ten at most. */
export function optaneSteps(o: OptaneView, option: OptaneOption, ctx: { cpu: string; boardMaker?: string }): string[] {
  const rst = rstFor(ctx.cpu);
  const msi = /msi|micro-star/i.test(ctx.boardMaker ?? "");
  const app = o.apps[0] ?? APP_NAME.oms;
  const target = o.candidates.find((c) => c.media === "hdd") ?? o.candidates[0];
  const targetWords = target ? `${target.name}${target.volumes.length ? ` (${target.volumes.join(", ")})` : ""}` : "the SATA drive to speed up";
  if (option === "off") {
    return [
      "Back up your files first, as Intel advises.",
      `Open ${o.apps.length ? app : `${APP_NAME.oms} (or the older Intel Optane Memory or Intel RST app)`}.`,
      "Go to the Intel Optane Memory tab and choose Disable, then confirm.",
      "Wait until it finishes, then choose Restart.",
      "Leave SATA Mode on RAID in the BIOS: switching it to AHCI can stop Windows from starting.",
      "After the restart, Rig's storage map shows the module as its own drive again.",
    ];
  }
  if (option === "extra") {
    const disk = o.disk != null ? `Disk ${o.disk}` : "the Optane disk";
    const size = o.sizeGb != null ? `about ${spaceText(o.sizeGb)}` : "small";
    return [
      ...(o.state !== "off" ? [`First turn Optane acceleration off in ${app}, and restart.`] : []),
      "Press Windows + X and choose Disk Management.",
      `Find ${disk}, ${size}, marked Unallocated. If Windows asks to initialize it, choose GPT.`,
      `Check the size before going on: formatting the wrong disk erases it.`,
      `Right-click the Unallocated space on ${disk} and choose New Simple Volume.`,
      "Keep the full size, pick a drive letter, format it as NTFS and give it a name like Scratch.",
      "Use it for small, fast scratch files. It no longer speeds up another drive this way.",
    ];
  }
  // Set up acceleration.
  const driver = `Intel's RST driver${rst ? ` (${rst})` : " for your processor"}`;
  const install = `Run Intel's RST setup (SetupRST.exe) in Windows. It also installs ${APP_NAME.oms} from the Microsoft Store.`;
  const enable = `In ${APP_NAME.oms}, open Intel Optane Memory, choose Enable, pick ${targetWords} and restart.`;
  if (o.mode === "raid") {
    return [
      "Back up your files first.",
      ...(o.driver?.intel ? [] : [`Get ${driver} from Intel's site.`, install]),
      ...(o.driver?.intel && !o.apps.length ? [`Install ${APP_NAME.oms} from the Microsoft Store.`] : []),
      enable,
    ];
  }
  const bios = msi
    ? `${BIOS_STEP} set Settings > Advanced > Integrated Peripherals > SATA Mode to RAID (Intel RST Premium) and turn on M.2/Optane Genie. Your board manual's SATA Mode page shows it.`
    : `${BIOS_STEP} set SATA Mode to RAID (Intel RST Premium) and turn on the board's Optane setting if it has one. Your board manual shows where.`;
  return [
    ...(o.mode === "unknown" ? ["Look at SATA Mode in the BIOS first. If it already says RAID, only the last two steps are needed."] : []),
    `Back up everything: Intel says switching SATA mode${o.mode === "ahci" ? " from AHCI" : ""} to RAID stops an installed Windows from starting, so its way is a fresh Windows install.`,
    `Make a Windows install USB and copy ${driver} onto it.`,
    bios,
    "Install Windows. When it can't see the drives, choose Load driver and pick the RST driver from the USB.",
    install,
    enable,
  ];
}
