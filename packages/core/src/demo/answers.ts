// The demo chat's answers to the questions Rig's own buttons and starters ask: whether there's a newer BIOS, how hot
// is too hot, quieter settings, what to upgrade first, overclocking, and what a Windows event means. Each answers from
// the demo PC's own parts and readings, in a few short lines.

import { appLink } from "../appLink";
import type { Source } from "../client";
import { laptopSupportPages } from "../manualParts";
import type { PC } from "../model";
import { limitsOf } from "../recordings";
import type { Inventory } from "../telemetry";

export interface DemoAnswer {
  /** What Rig shows it's doing, a beat at a time, before it answers. */
  doing: string[];
  text: string;
  steps?: string[];
  sources?: Source[];
}

const heat = (part: string, label: string): Source => ({ label, kind: "Your PC", url: appLink({ kind: "part", part, tab: "heat" }) });

/** "Is there a newer BIOS for my …": the version and date Rig read, where to check, and that Rig never flashes it. */
function bios(pc: PC): DemoAnswer {
  const [id, part] = Object.entries(pc.parts ?? {}).find(([, p]) => p.driver?.installed.startsWith("BIOS")) ?? [];
  const d = part?.driver;
  if (!id || !part || !d) {
    return { doing: ["Reading your BIOS version"], text: `Rig hasn't read ${pc.name}'s BIOS version yet. Once it has, it shows on the board's BIOS tab, and the maker's support page for your exact board lists any newer one. Rig never updates firmware itself.` };
  }
  const version = d.installed.replace(/^BIOS\s*/, "");
  const when = d.note ? `, ${d.note.replace(/\.$/, "").replace(/^From /, "dated ").replace(/^Installed /, "installed ")}` : "";
  const maker = Object.keys(laptopSupportPages).find((m) => part.name.toLowerCase().startsWith(m.toLowerCase()));
  const where = maker ? `${maker}'s support page` : "the maker's support page";
  return {
    doing: ["Reading your BIOS version"],
    text: `${pc.name} has BIOS ${version}${when}. To see if there's a newer one, find the ${part.name} on ${where}, open its BIOS downloads and compare the newest version with yours.\n\nUpdate only for a fix you need, like support for a new processor or a stability or security fix, and follow the maker's own steps. Rig never updates or flashes firmware itself.`,
    sources: [
      { label: `${part.name}, BIOS`, kind: "Your PC", url: appLink({ kind: "part", part: id, tab: "drivers" }) },
      ...(maker ? [{ label: `${maker} support`, kind: "Maker" as const, url: laptopSupportPages[maker] }] : []),
    ],
  };
}

/** "How hot is too hot": each part's own limit, what's normal, and where it is now. */
function tooHot(pc: PC): DemoAnswer {
  const lim = limitsOf(pc);
  const cpu = pc.parts?.cpu, gpu = pc.parts?.gpu;
  if (lim.cpu == null && lim.gpu == null) {
    return { doing: ["Looking at your temperatures"], text: `Rig hasn't read ${pc.name}'s temperatures yet. Most processors and graphics cards slow themselves down to protect themselves somewhere between 85 and 105°C, and Rig shows each part's own limit once it has read it.` };
  }
  const limits = [
    lim.cpu != null && `its processor at ${lim.cpu}°C`,
    lim.gpu != null && `its graphics card at ${lim.gpuGuess ? "about " : ""}${lim.gpu}°C`,
  ].filter(Boolean).join(" and ");
  const now = [cpu?.temp != null && `the processor is at ${cpu.temp}°C`, gpu?.temp != null && lim.gpu != null && `the graphics card at ${gpu.temp}°C`].filter(Boolean).join(" and ");
  const roomy = [[cpu?.temp, lim.cpu], [gpu?.temp, lim.gpu]].every(([t, l]) => t == null || l == null || t <= l - 10);
  const idle = pc.kind === "laptop" ? "At rest, 40 to 55°C is typical for a laptop." : "At rest, 30 to 50°C is typical.";
  return {
    doing: ["Looking at your temperatures", "Reading each part's limit"],
    text: `Too hot is the point where a part slows itself down to protect itself. On ${pc.name} that's ${limits}.\n\nWhile gaming, anything up to about 10° under those is normal${pc.kind === "laptop" ? "; laptops run closer to their limit by design" : ""}. ${idle}${now ? ` Right now ${now}${roomy ? ", well within range" : ""}.` : ""}`,
    sources: [...(lim.cpu != null ? [heat("cpu", "Processor, Heat")] : []), ...(lim.gpu != null ? [heat("gpu", "Graphics card, Heat")] : [])],
  };
}

/** Quieter without losing much: the game settings that cost the most heat for the least you'd see. */
function settings(pc: PC, inv: Inventory, text: string): DemoAnswer {
  const m = /^(.+?) keeps my graphics card at (\d+%)/i.exec(text);
  const game = m?.[1], pct = m?.[2];
  const screen = inv.displays.find((d) => d.primary) ?? inv.displays[0];
  const hz = screen?.maxRefreshHz;
  const upscale = /amd|radeon/i.test(pc.parts?.gpu?.name ?? "") ? "FSR" : /intel|arc/i.test(pc.parts?.gpu?.name ?? "") ? "XeSS" : "DLSS";
  return {
    doing: ["Looking at what keeps the graphics card busy"],
    text: `${game ? `${game} keeps the graphics card at ${pct}` : "Games keep the graphics card working flat out"}, so its fans spin fast to cool it. These settings make it work less, and you'd hardly see the difference. The card runs cooler and the fans slow down.`,
    steps: [
      hz ? `Cap the frame rate just under your screen's refresh rate: ${hz - 3} fps on its ${hz} Hz.` : "Cap the frame rate just under your screen's refresh rate.",
      `Turn on ${upscale} at Quality.`,
      "Lower shadows and volumetric fog or clouds one step. They cost the most for the least you'd see.",
    ],
  };
}

/** "What should I upgrade first?": the rule of thumb, what this PC's memory and drives say, and Upgrades for the pick. */
function upgrade(pc: PC, inv: Inventory): DemoAnswer {
  const gb = Math.round(inv.memory.totalMb / 1024);
  const total = inv.volumes.reduce((n, v) => n + v.sizeGb, 0), free = inv.volumes.reduce((n, v) => n + v.freeGb, 0);
  const full = total ? Math.round((1 - free / total) * 100) : 0;
  const fact = gb && gb < 16 ? `With ${gb} GB of memory, adding more is the cheapest change you'd notice.`
    : total && full >= 80 ? `Its drives are ${full}% full, so more storage is the change you'd notice first.`
    : gb ? `With ${gb} GB of memory and ${Math.round(free).toLocaleString("en-US")} GB free on its drives, neither is holding ${pc.name} back.` : "";
  return {
    doing: ["Looking at your parts", "Checking what fits"],
    text: `For games, the graphics card makes the biggest difference. More memory or a bigger SSD helps when the PC feels slow or full outside games. ${fact}\n\nOpen Upgrades for Rig's pick for ${pc.name}: it lists what fits, what each upgrade gets you, and where it goes on the board.`.replace(/  +/g, " "),
  };
}

/** Overclocking and undervolting: Rig doesn't, and says what it can do instead. */
function overclock(pc: PC): DemoAnswer {
  const lim = limitsOf(pc).gpu;
  return {
    doing: [],
    text: `Rig doesn't overclock or undervolt. Changing clock speeds and voltages can make a PC crash or stop starting, so that's left to you and the maker's own tool, like MSI Afterburner for a graphics card.\n\nIf you try it, Rig can still help: Logs shows whether the card stays under its ${lim != null ? `${lim}°C ` : ""}limit and whether the graphics driver resets.`,
  };
}

/** What Ask is asked about a Windows event, by the event's title. */
const EVENTS: [RegExp, (pc: PC) => Omit<DemoAnswer, "doing">][] = [
  [/turned off without shutting down|stopped suddenly/i, (pc) => ({
    text: `Windows didn't get to shut down. The power was cut, the power button was held in, or the PC stopped and restarted by itself.\n\nOnce, after a power cut or a held button, it's nothing to worry about. If ${pc.name} turned off by itself, the usual causes are the power supply or heat. Check the power cable is pushed in at both ends. If it happens again, ask me to record so we catch what led up to it.`,
  })],
  [/graphics driver stopped/i, (pc) => {
    const lim = limitsOf(pc).gpu;
    const card = pc.parts?.gpu?.name ?? "";
    const maker = /nvidia|geforce/i.test(card) ? "NVIDIA's" : /amd|radeon/i.test(card) ? "AMD's" : "the card maker's";
    return {
      text: `That's the screen going black for a second or two. The graphics driver stopped responding, and Windows restarted it so the game could carry on. It isn't a full crash.\n\nWhen it happens while the graphics card is hot${lim != null ? `, near its ${lim}°C limit` : ""}, heat is the usual cause. When the card is cool, it's the driver or an overclock. Logs shows how hot the card was at the time.`,
      steps: ["Clean the dust from the intake filters and the graphics card's fans.", `If it happens again, do a clean install of the graphics driver from ${maker} site.`, "Undo any overclock on the card."],
    };
  }],
  [/blue screen|windows crashed/i, () => ({
    text: "Windows stopped with a blue screen and restarted. One on its own is often a driver. If it keeps happening, the usual causes are a memory speed or overclock that isn't stable, or a driver that needs updating.",
    steps: ["Update the graphics and chipset drivers.", "Turn off any overclock, and try the standard memory speed for a few days.", "Run Windows Memory Diagnostic from the Start menu."],
  })],
  [/hardware error was corrected/i, () => ({
    text: "The processor caught a small error and fixed it itself. Nothing crashed. Once in a while is normal. If it starts showing up every day, update the BIOS and turn off any overclock.",
  })],
  [/drive reported a problem/i, () => ({
    text: "Windows had to try a read or write on a drive again. Once is usually a busy moment or a loose cable, and nothing was lost. If it keeps happening, back up that drive and check its health on the Storage page.",
  })],
  [/crashed|stopped responding/i, () => ({
    text: "That app closed on its own, and Windows and your other apps kept running. One crash is usually the app itself. If it keeps happening, update the app or reinstall it.",
  })],
];
function event(pc: PC, title: string): DemoAnswer {
  const reply = EVENTS.find(([re]) => re.test(title))?.[1](pc)
    ?? { text: "Windows logs messages like this often, and one on its own is rarely a problem. If something stopped working at that time, ask me to record and I'll catch it if it happens again." };
  return { doing: ["Reading what Windows logged"], ...reply };
}

/** The demo's answer to one of these questions, or null to let the demo's other answers take it. */
export function demoAnswer(text: string, pc: PC, inv: Inventory): DemoAnswer | null {
  const q = text.toLowerCase();
  const logged = /windows logged "([^"]+)"/i.exec(text);
  if (logged) return event(pc, logged[1]);
  if (/\bbios\b/.test(q) && /newer|update|latest|version|out of date|flash/.test(q) && !/secure boot|virtuali/.test(q)) return bios(pc);
  if (/over-?clock|undervolt/.test(q)) return overclock(pc);
  if (/too hot|how hot|temperature limit|max(imum)? temp/.test(q)) return tooHot(pc);
  if (/quieter|quiet without|(which|what) settings|game settings|frame ?rate cap/.test(q)) return settings(pc, inv, text);
  if (/upgrade first|what (should|to) (i )?upgrade|worth upgrading|best upgrade/.test(q)) return upgrade(pc, inv);
  return null;
}
